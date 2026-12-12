import { clipAudio } from "./referenceClips";

// Only clip-wide statistics and three RMS levels leave the analyser. Confidence
// is evidence for a periodic pulse or a prevailing triad, not a probability.
export type ReferenceAnalysis = {
  durationSeconds: number;
  tempoBpm: number | null;
  tempoConfidence: number;
  onsetsPerSecond: number | null;
  spectralCentroidHz: number | null;
  dynamicRangeDb: number | null;
  tonalCenter: string | null;
  mode: "major" | "minor" | null;
  tonalConfidence: number;
  energyDbfs: [number | null, number | null, number | null];
};

const MAX_BYTES = 900_000; // Same cap as the listening map importer.
const RATE = 12_000;
const HOP = RATE / 100;
const SIZE = 2048;
const round = (value: number) => Math.round(value * 100) / 100;

async function selectedAudio(id: number, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!Number.isSafeInteger(id) || id < 1 || id > 9999) throw Error("mood.audioError");
  const res = await fetch(clipAudio(id), { signal, credentials: "omit", referrerPolicy: "no-referrer" });
  if (!res.ok || !res.body || Number(res.headers.get("content-length")) > MAX_BYTES) {
    void res.body?.cancel().catch(() => {});
    throw Error("mood.audioError");
  }
  const reader = res.body.getReader();
  const bytes = new Uint8Array(MAX_BYTES);
  let size = 0;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.length > MAX_BYTES) throw Error("error.budget");
      bytes.set(value, size);
      size += value.length;
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
    reader.releaseLock();
  }
  signal.throwIfAborted();
  if (!size) throw Error("mood.audioError");
  // Web Audio decoding itself cannot be cancelled. Drop the result immediately
  // if the user changes references while the browser is decoding.
  const context = new OfflineAudioContext(1, 1, RATE);
  const decoding = context.decodeAudioData(bytes.buffer.slice(0, size));
  const audio = await new Promise<AudioBuffer>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    decoding.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
  if (audio.sampleRate !== RATE || ![1, 2].includes(audio.numberOfChannels) ||
      !audio.length || audio.length > RATE * 30) throw Error("error.budget");
  return audio;
}

// Accumulate one magnitude spectrum over the entire excerpt. No note sequence
// or time-resolved pitch information is kept.
async function spectrum(channels: Float32Array[], signal: AbortSignal) {
  const sums = new Float64Array(SIZE / 2);
  const re = new Float64Array(SIZE), im = new Float64Array(SIZE);
  const hann = re.map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  let start = performance.now();
  for (const samples of channels) {
    for (let offset = 0; offset + SIZE <= samples.length; offset += SIZE / 2) {
      // Bound main-thread work even on slower devices and allow user cancellation.
      if (performance.now() - start >= 6) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        signal.throwIfAborted();
        start = performance.now();
      }
      // Radix-2 FFT with bit-reversed input.
      im.fill(0);
      for (let i = 0, j = 0; i < SIZE; i++) {
        re[j] = samples[offset + i] * hann[i];
        let bit = SIZE >> 1;
        while (j & bit) { j ^= bit; bit >>= 1; }
        j ^= bit;
      }
      for (let half = 1; half < SIZE; half *= 2) {
        for (let k = 0; k < half; k++) {
          const c = Math.cos(Math.PI * k / half), s = -Math.sin(Math.PI * k / half);
          for (let i = k; i < SIZE; i += 2 * half) {
            const j = i + half;
            const x = c * re[j] - s * im[j], y = c * im[j] + s * re[j];
            re[j] = re[i] - x;
            im[j] = im[i] - y;
            re[i] += x;
            im[i] += y;
          }
        }
      }
      for (let k = 1; k < sums.length; k++) sums[k] += Math.hypot(re[k], im[k]);
    }
  }
  return sums;
}

function harmony(bins: Float64Array) {
  const chroma = new Float64Array(12);
  let total = 0;
  for (let i = Math.ceil(80 * SIZE / RATE); i * RATE / SIZE <= 1400; i++) {
    const a = bins[i - 1], b = bins[i], c = bins[i + 1];
    // Only prominent local peaks contribute. Interpolate between frequency
    // bins to reduce semitone rounding errors in the lower register.
    if (b <= a || b <= c || b < 0.8 * (bins[i - 3] + bins[i + 3])) continue;
    const hz = (i + 0.5 * (c - a) / (2 * b - a - c)) * RATE / SIZE;
    chroma[Math.round(69 + 12 * Math.log2(hz / 440)) % 12] += b;
    total += b;
  }
  const unknown = { tonalCenter: null, mode: null, tonalConfidence: 0 };
  if (!total) return unknown;
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const candidates = names.flatMap((root, i) => ([3, 4] as const).map((third) => {
    const tones = [chroma[i], chroma[(i + third) % 12], chroma[(i + 7) % 12]];
    return { root, third, share: (tones[0] + tones[1] + tones[2]) / total, weakest: Math.min(...tones) / total };
  })).sort((a, b) => b.share - a.share);
  const [best, next] = candidates;
  const gap = best.share - next.share;
  if (best.share < 0.48 || best.weakest < 0.06 || gap < 0.07) return unknown;
  return {
    tonalCenter: best.root,
    mode: best.third === 4 ? "major" as const : "minor" as const,
    tonalConfidence: round(Math.min(1, best.share, 3 * gap)),
  };
}

// Count distinct attacks on a 10 ms grid. Vote for a pulse using all pairs
// separated by 1/3–1 second, with a small tolerance for human timing.
function rhythm(level: number[], seconds: number) {
  const threshold = Math.max(...level) * 0.08;
  const attacks: number[] = [];
  const rise = level.map((v, i) => {
    const before = (level[i - 1] ?? 0) + (level[i - 2] ?? 0);
    const after = v + (level[i + 1] ?? v);
    return Math.max(0, after - before * 1.3);
  });
  for (let i = 0; i < rise.length; i++) {
    if (rise[i] <= threshold || rise[i] < (rise[i - 1] ?? 0) || rise[i] <= (rise[i + 1] ?? 0)) continue;
    const prev = attacks.at(-1);
    if (prev == null || i - prev >= 8) attacks.push(i);
    else if (rise[i] > rise[prev]) attacks[attacks.length - 1] = i;
  }
  const onsetsPerSecond = seconds >= 1 ? round(attacks.length / seconds) : null;
  const unknown = { tempoBpm: null, tempoConfidence: 0, onsetsPerSecond };
  if (attacks.length < 4 || attacks.at(-1)! - attacks[0] < 150) return unknown;
  const pairs = new Float64Array(104);
  for (let i = 0; i < attacks.length; i++) {
    for (let j = i + 1; j < attacks.length; j++) {
      const lag = attacks[j] - attacks[i];
      if (lag >= pairs.length) break;
      pairs[lag]++;
    }
  }
  let best = 0, period = 0;
  for (let lag = 33; lag <= 100; lag++) {
    let votes = 0, weighted = 0;
    for (let d = -3; d <= 3; d++) {
      const count = pairs[lag + d] * (1 - Math.abs(d) * 0.15);
      votes += count;
      weighted += count * (lag + d);
    }
    if (votes > best) { best = votes; period = weighted / votes; }
  }
  const confidence = best / (attacks.length - 1);
  if (confidence < 0.5) return unknown;
  return { tempoBpm: Math.round(6000 / period), tempoConfidence: round(confidence), onsetsPerSecond };
}

export async function analyzeReference(id: number, signal: AbortSignal): Promise<ReferenceAnalysis> {
  const audio = await selectedAudio(id, signal);
  signal.throwIfAborted();
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
  const seconds = audio.length / RATE;
  const energy = [0, 0, 0];
  const power = new Float64Array(Math.ceil(audio.length / HOP));
  // Sum channel powers without cancelling stereo material of opposite phase.
  for (const samples of channels) {
    for (let i = 0; i < samples.length; i++) {
      const value = samples[i] ** 2 / channels.length;
      if (!Number.isFinite(value)) throw Error("mood.audioError");
      energy[Math.floor(3 * i / audio.length)] += value;
      power[Math.floor(i / HOP)] += value;
    }
  }
  const levels = Array.from(power, (v, i) => Math.sqrt(v / Math.min(HOP, audio.length - i * HOP)));
  // Use longer 50 ms RMS windows for dynamics so the phase of a bass note
  // does not count as a change in level. Ignore silence below -80 dBFS.
  const active: number[] = [];
  for (let i = 0; i < power.length; i += 5) {
    const count = Math.min(5 * HOP, audio.length - i * HOP);
    const mean = power.subarray(i, i + 5).reduce((a, b) => a + b) / count;
    if (mean > 1e-8) active.push(mean);
  }
  active.sort((a, b) => a - b);
  const db = (value: number) => value > 0 ? round(10 * Math.log10(value * 3 / audio.length)) : null;
  const base = {
    durationSeconds: round(seconds),
    energyDbfs: energy.map(db) as ReferenceAnalysis["energyDbfs"],
    dynamicRangeDb: null, spectralCentroidHz: null,
    tempoBpm: null, tempoConfidence: 0, onsetsPerSecond: null,
    tonalCenter: null, mode: null, tonalConfidence: 0,
  };
  if (!active.length) return base;
  const percentile = (p: number) => active[Math.floor((active.length - 1) * p)];
  const bins = await spectrum(channels, signal);
  const sum = bins.reduce((a, b) => a + b, 0);
  const weighted = bins.reduce((a, b, i) => a + b * i, 0);
  return {
    ...base,
    dynamicRangeDb: active.length >= 10 ? round(10 * Math.log10(percentile(0.9) / percentile(0.1))) : null,
    spectralCentroidHz: sum ? Math.round(weighted / sum * RATE / SIZE) : null,
    ...rhythm(levels, seconds),
    ...harmony(bins),
  };
}
