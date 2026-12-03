import calibration from "./foleyCalibration.json";
import {
  foleyFrames, foleyRate as rate, normalizeFoleyParameters, rulerPeriodScale,
  type CrumpleParameters, type FoleyScene, type RulerParameters,
} from "./foleyParameters";
import { resampledFrameReader } from "./sampleGesture";

// The calibration stores modal parameters and band envelopes from CC0 references.
// Ruler: https://freesound.org/people/alienistcog/sounds/124719/
// Foil: https://freesound.org/people/Anthousai/sounds/337524/
// Wrapper: https://freesound.org/people/G.M_Isaac/sounds/860166/
// Can: https://freesound.org/people/Mariayolanda511/sounds/850563/
const tau = 2 * Math.PI;
const frequencies = Array.from({ length: 16 }, (_, i) => 160 * (13500 / 160) ** (i / 15));
const eventCount = { crumpleFoil: 34, crumpleWrapper: 22, crushCan: 9 };
type CrumpleScene = keyof typeof eventCount;
type ReserveOperations = (count: number) => void;

function noiseSource(seed: number) {
  seed = (seed >>> 0) || 1;
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
}

function condition(signal: Float32Array, peak: number) {
  let maximum = 0;
  for (const value of signal) maximum = Math.max(maximum, Math.abs(value));
  const scale = peak / (maximum || 1);
  const fade = Math.min(320, Math.floor(signal.length / 4));
  for (let i = 0; i < signal.length; i++)
    signal[i] *= scale * Math.min(1, i / 12, (signal.length - 1 - i) / fade);
  return signal;
}

function renderRuler(parameters: RulerParameters, seed: number, reserve: ReserveOperations) {
  const { overhangMm, deflectionMm } = parameters;
  const model = calibration.ruler, { strikes } = model;
  const periodScale = rulerPeriodScale(overhangMm), force = deflectionMm / 4;
  const frames = foleyFrames(parameters);
  reserve(frames * 40);
  const signal = new Float32Array(frames), random = noiseSource(seed);
  const bands = model.edges.slice(1).map((hi, i) => {
    const lo = model.edges[i], center = Math.sqrt(lo * hi), pole = Math.exp(-Math.PI * (hi - lo) / rate);
    const p = 2 * pole * Math.cos(tau * center / rate), q = pole * pole;
    // Unit-variance drive makes the band envelopes independent of resonator bandwidth.
    const drive = Math.sqrt((1 - q) * ((1 + q) ** 2 - p * p) / (1 + q));
    return { p, q, drive, last: 0, older: 0 };
  });
  let position = model.start;
  strikes.forEach((hit, index) => {
    const offset = Math.round(position);
    position += periodScale * hit.frames;
    const frames = Math.round(position) - offset, progress = index / (strikes.length - 1);
    const ringGain = Math.exp((force - 1) * 1.7 * progress);
    const brightGain = ringGain * force ** 0.47;
    const previous = strikes[Math.max(0, index - 1)], next = strikes[Math.min(strikes.length - 1, index + 1)];
    for (let i = 0; i < frames; i++) {
      const phase = i / frames, neighbour = phase < 0.5 ? previous : next;
      const mix = Math.max(0, Math.abs(phase - 0.5) - 0.30) * 2.5;
      let body = 0;
      for (let k = 0; k < hit.body.length; k++) {
        const [a, b] = hit.body[k], [c, d] = neighbour.body[k], theta = tau * (k + 1) * phase;
        body += (a + (c - a) * mix) * Math.cos(theta) + (b + (d - b) * mix) * Math.sin(theta);
      }
      // The broadband transient keeps its own timescale as the bending pitch changes.
      const u = Math.min(1, i / Math.min(frames, hit.frames)), f = u * (hit.noise.length - 1);
      const j = Math.floor(f), alpha = f - j;
      const env1 = hit.noise[j], env2 = hit.noise[Math.min(j + 1, hit.noise.length - 1)];
      let texture = 0;
      for (let k = 0; k < bands.length; k++) {
        const band = bands[k];
        const value = band.p * band.last - band.q * band.older + band.drive * (random() * 2 - 1) * Math.sqrt(3);
        band.older = band.last;
        band.last = value;
        texture += value * (env1[k] + alpha * (env2[k] - env1[k]));
      }
      const tail = Math.exp(-Math.max(0, i - hit.frames) / (rate * 0.0015));
      signal[offset + i] += body * ringGain + texture * brightGain * tail;
    }
    // Local contact resonances are re-excited at each strike.
    for (const [delay, hz, decay, c, s] of hit.modes) {
      const at = offset + Math.round(delay * Math.min(periodScale, Math.sqrt(periodScale)));
      const frequency = Math.min(rate * 0.46, hz * (107 / overhangMm) ** 0.12);
      const length = Math.min(signal.length - at, Math.ceil(rate * decay * 7), Math.max(0, offset + frames - at + 32));
      for (let i = 0; i < length; i++) {
        const t = i / rate, theta = tau * frequency * t;
        const envelope = (1 - Math.exp(-t / 0.00008)) * Math.exp(-t / decay);
        signal[at + i] += brightGain * envelope * Math.min(1, (length - i) / 32) *
          (c * Math.cos(theta) + s * Math.sin(theta));
      }
    }
  });
  const begin = model.start, end = Math.round(position);
  for (let i = 0; i < Math.min(128, end - begin); i++) {
    signal[begin + i] *= i / 128;
    signal[end - 1 - i] *= i / 128;
  }
  return condition(signal, Math.min(0.9, 0.65 * Math.sqrt(force)));
}

function renderCrumple(type: CrumpleScene, parameters: CrumpleParameters, seed: number, reserve: ReserveOperations) {
  const force = parameters.pressure / 100, bank = calibration[type], step = 128;
  const can = type === "crushCan", strokes = can ? 2 : 3;
  const count = Math.round(eventCount[type] * (0.45 + force));
  const frames = foleyFrames(parameters);
  const templateFrames = Math.max(...bank.map(shape => shape.length)) * step;
  reserve(frames * 2 + count * templateFrames * frequencies.length + (can ? strokes * 3 * Math.ceil(rate * 0.115) : 0));
  const signal = new Float32Array(frames), random = noiseSource(seed);
  for (let event = 0; event < count; event++) {
    const stroke = event % strokes, progress = (stroke + 0.12 + 0.70 * (random() + random()) / 2) / strokes;
    const offset = Math.floor(progress * (signal.length - rate * 0.14));
    const amplitude = (0.17 + 0.83 * random() ** 2) * (0.45 + force);
    const shape = bank[Math.floor(random() * bank.length)], pitch = 0.9 + 0.18 * random();
    const length = Math.min(shape.length * step, signal.length - offset);
    for (let band = 0; band < frequencies.length; band++) {
      const hz = frequencies[band] * pitch, w = tau * hz / rate;
      const radius = Math.exp(-Math.PI * (0.30 * hz) / rate), feedback = 2 * radius * Math.cos(w);
      const drive = Math.sqrt(2 * (1 - radius * radius)) * Math.sin(w), tilt = (0.8 + 0.35 * force) ** (band / 5);
      let older = 0, last = 0;
      for (let i = 0; i < length; i++) {
        const frame = Math.floor(i / step), frac = (i % step) / step;
        const envelope = (shape[frame][band] * (1 - frac) + (shape[frame + 1]?.[band] ?? 0) * frac) / 255;
        const value = feedback * last - radius * radius * older + drive * (random() * 2 - 1);
        signal[offset + i] += amplitude * tilt * envelope * value;
        older = last;
        last = value;
      }
    }
    if (can && event < strokes) {
      for (const frequency of [365, 730, 1280]) {
        const hz = frequency * pitch;
        for (let i = 0; i < rate * 0.115 && offset + i < signal.length; i++) {
          const t = i / rate;
          signal[offset + i] += 0.34 * amplitude * Math.min(1, i / 9) *
            Math.exp(-t * (37 + frequency * 0.018)) * Math.sin(tau * hz * t);
        }
      }
    }
  }
  return condition(signal, 0.40 + 0.35 * force);
}

export function renderFoley(type: FoleyScene, input: unknown, sampleRate: number, seed: number,
  requestedFrames: number, reserve: ReserveOperations) {
  const natural = type === "rulerPluck"
    ? renderRuler(normalizeFoleyParameters(type, input), seed, reserve)
    : renderCrumple(type, normalizeFoleyParameters(type, input), seed, reserve);
  if (rate === sampleRate) return natural;
  const length = Math.min(requestedFrames, Math.ceil(natural.length * sampleRate / rate));
  reserve(length * (2 * Math.ceil(10 * Math.max(1, rate / sampleRate)) + 1));
  const read = resampledFrameReader(natural, rate, { sampleRate, offset: 0, dc: 0 });
  return Float32Array.from({ length }, (_, i) => read(i));
}
