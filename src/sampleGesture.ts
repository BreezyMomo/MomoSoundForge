/** A virtual recording reconstructed from the original PCM and an authored performance. */
export type SampleGesture = {
  sampleRate: number;
  frames: number;
  offset: number;
  dc: number;
  fadeIn: number;
  fadeOut: number;
  grains?: { hop: number; starts: number[] };
  pitch?: [number, number][];
  gain?: [number, number][];
};

const integer = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max;
const finite = (v: number, min: number, max: number) => Number.isFinite(v) && v >= min && v <= max;

export function validSampleGesture(g: SampleGesture, sourceFrames: number, sourceRate: number) {
  if (!g || !integer(g.sampleRate, 8000, 192000) || !integer(g.frames, 2, 5_760_000) ||
      !integer(g.offset, 0, sourceFrames - 2) || !finite(g.dc, -1, 1) ||
      !integer(g.fadeIn, 0, g.frames) || !integer(g.fadeOut, 0, g.frames)) return false;
  const sourceLength = Math.ceil((sourceFrames - g.offset) * g.sampleRate / sourceRate);
  let stretchedLength = sourceLength;
  if (g.grains !== undefined) {
    const grains = g.grains;
    if (!grains || !integer(grains.hop, 2, 16384) || !Array.isArray(grains.starts) ||
        !grains.starts.length || grains.starts.length > 4096 || grains.starts[0] !== 0 ||
        !grains.starts.every(start => integer(start, 0, sourceLength - 2 * grains.hop))) return false;
    stretchedLength = (grains.starts.length + 1) * grains.hop;
  }
  const curve = (points: [number, number][] | undefined, limit: number, valueMax: number, ascending: boolean) =>
    points === undefined || (Array.isArray(points) && points.length > 0 && points.length <= limit &&
      points.every((point, i) => Array.isArray(point) && point.length === 2 &&
        finite(point[0], 0, g.frames) && finite(point[1], 0, valueMax) &&
        (!i || (point[0] > points[i - 1][0] && (!ascending || point[1] >= points[i - 1][1])))));
  // A stretched performance may deliberately read into silence after the last grain.
  return curve(g.pitch, 8192, Math.max(stretchedLength, 4 * g.frames), true) && curve(g.gain, 1024, 8, false);
}

function curveReader(points: [number, number][]) {
  let i = 0;
  return (x: number) => {
    // A note normally reads forward. A loop may return to an earlier frame.
    while (i > 0 && points[i][0] > x) i--;
    while (i < points.length - 1 && points[i + 1][0] <= x) i++;
    const here = points[i], next = points[i + 1];
    if (!next || x <= here[0]) return here[1];
    return here[1] + (next[1] - here[1]) * (x - here[0]) / (next[0] - here[0]);
  };
}

function bessel0(x: number) {
  let term = 1, sum = 1;
  for (let i = 1; i <= 14; i++) {
    term *= (x / (2 * i)) ** 2;
    sum += term;
  }
  return sum;
}

const kaiserNorm = bessel0(5);
function lowPassTap(x: number) {
  if (Math.abs(x) > 10) return 0;
  const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
  return sinc * bessel0(5 * Math.sqrt(Math.max(0, 1 - (x / 10) ** 2))) / kaiserNorm;
}
const normalization = new Map<number, number>();
function firScale(grid: number) {
  const cached = normalization.get(grid);
  if (cached !== undefined) return cached;
  let integral = 0;
  for (let j = -10 * grid; j <= 10 * grid; j++) integral += lowPassTap(j / grid);
  const scale = grid / integral;
  normalization.set(grid, scale);
  return scale;
}

// A centered Kaiser FIR (beta 5, ten zero crossings) matches the author's polyphase resampler.
// Each phase has its own coefficients. Long relatively prime rates use a bounded phase table.
export function resampledFrameReader(data: Float32Array, sourceRate: number, gesture: Pick<SampleGesture, "offset" | "dc" | "sampleRate">) {
  const { offset, dc, sampleRate } = gesture;
  if (sourceRate === sampleRate) return (p: number) =>
    p < 0 || p + offset >= data.length ? 0 : data[p + offset] - dc;
  const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;
  const divisor = gcd(sourceRate, sampleRate), up = sampleRate / divisor, down = sourceRate / divisor;
  const phases = Math.min(1024, up), cutoff = Math.min(1, up / down), radius = Math.ceil(10 / cutoff);
  const bank = new Map<number, Float64Array>();
  // FIR DC normalization is shared by all phases, as in firwin(scale=True).
  const scale = firScale(Math.min(1024, Math.max(up, down))) * cutoff;
  const phaseKernel = (phase: number) => {
    let k = bank.get(phase);
    if (k) return k;
    k = Float64Array.from({length: 2 * radius + 1}, (_, j) =>
      scale * lowPassTap((j - radius - phase / phases) * cutoff));
    bank.set(phase, k);
    return k;
  };
  // Neighboring grains and interpolation reuse the same integer frames.
  const blocks = new Map<number, Float64Array>();
  const available = Math.ceil((data.length - offset) * up / down);
  const blockSize = 128;
  return (p: number) => {
    if (p < 0 || p >= available) return 0;
    const block = Math.floor(p / blockSize);
    let result = blocks.get(block);
    if (!result) {
      result = new Float64Array(Math.min(blockSize, available - block * blockSize));
      for (let j = 0; j < result.length; j++) {
        const index = (block * blockSize + j) * down;
        const center = Math.floor(index / up);
        const phase = Math.floor((index % up) * phases / up + 0.5);
        const kernel = phaseKernel(phase);
        const start = center - radius;
        let value = 0;
        for (let n = Math.max(0, -start); n < kernel.length && start + n + offset < data.length; n++)
          value += kernel[n] * (data[offset + start + n] - dc);
        result[j] = value;
      }
      blocks.set(block, result);
    }
    return result[p - block * blockSize];
  };
}

/** Read the same virtual Float32 recording at fractional positions as an ordinary sample. */
export function gestureReader(data: Float32Array, sourceRate: number, g: SampleGesture) {
  const native = resampledFrameReader(data, sourceRate, g);
  const grains = g.grains, pitch = g.pitch && curveReader(g.pitch), gain = g.gain && curveReader(g.gain);
  const grainAt = (p: number) => {
    if (!grains) return native(p);
    const { starts, hop } = grains, k = Math.floor(p / hop), local = p - k * hop;
    if (!k) return native(local);
    if (k > starts.length) return 0;
    const previous = native(starts[k - 1] + hop + local);
    if (k === starts.length) return previous;
    const weight = Math.sin(.5 * Math.PI * (local + .5) / hop) ** 2;
    return previous + (native(starts[k] + local) - previous) * weight;
  };
  const frame = (p: number) => {
    const pos = pitch ? pitch(p) : p;
    const i = Math.floor(pos);
    let value = grainAt(i);
    if (pos !== i) value += (grainAt(i + 1) - value) * (pos - i);
    if (gain) value *= gain(p);
    if (g.fadeIn > 1 && p < g.fadeIn) value *= p / (g.fadeIn - 1);
    if (g.fadeOut > 1 && p >= g.frames - g.fadeOut)
      value *= Math.cos(.5 * Math.PI * (p - g.frames + g.fadeOut) / (g.fadeOut - 1)) ** 2;
    return Math.fround(value);
  };
  return (p: number) => {
    if (p < 0 || p >= g.frames - 1) return 0;
    const i = Math.floor(p), value = frame(i);
    return p === i ? value : value + (frame(i + 1) - value) * (p - i);
  };
}
