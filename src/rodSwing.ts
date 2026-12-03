// Dry, mono rod-in-air model after Selfridge, Moffat & Reiss (2017),
// https://doi.org/10.3390/app7111177 . Table 2 gives these eight broom-handle
// stations. We keep the stations fixed while exploring other cylinder diameters.
const positions = Object.freeze([0, 0.313, 0.625, 0.760, 0.895, 1.030, 1.165, 1.300]);
const geometry = Object.freeze({
  rodLengthM: 1.30,
  armRadiusM: 0.35,
  arcDegrees: 120,
  micOffsetM: 0.20,
  positionsM: positions,
  strouhal: 0.20,
});

export const rodSwingLimits = {
  diameterMm: [10, 40],
  speedMps: [6, 24],
} as const;
export type RodSwingParameters = Record<keyof typeof rodSwingLimits, number>;
export type RodSwingField = `rodSwing.${keyof RodSwingParameters}`;
export function rodSwingParameterKey(field: string): keyof RodSwingParameters | undefined {
  if (field === "rodSwing.diameterMm") return "diameterMm";
  if (field === "rodSwing.speedMps") return "speedMps";
}
export const defaultRodSwingSeed = 2017;

export function defaultRodSwingParameters(): RodSwingParameters {
  return { diameterMm: 27, speedMps: 16 };
}

export function normalizeRodSwingParameters(value: unknown): RodSwingParameters {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      !Object.hasOwn(value, "diameterMm") || !Object.hasOwn(value, "speedMps") || Object.keys(value).length !== 2)
    throw Error("Invalid rod swing parameters");
  const { diameterMm, speedMps } = value as RodSwingParameters;
  if (!Number.isFinite(diameterMm) || diameterMm < rodSwingLimits.diameterMm[0] || diameterMm > rodSwingLimits.diameterMm[1] ||
      !Number.isFinite(speedMps) || speedMps < rodSwingLimits.speedMps[0] || speedMps > rodSwingLimits.speedMps[1])
    throw Error("Invalid rod swing parameters");
  return { diameterMm, speedMps };
}

const twoPi = 2 * Math.PI;
const tipRadius = geometry.armRadiusM + geometry.rodLengthM;
const sweepAngle = geometry.arcDegrees * Math.PI / 180;
const viscosity = 1.5e-5; // Kinematic viscosity of room-temperature air, m²/s.

export function describeRodSwing({ diameterMm, speedMps }: RodSwingParameters) {
  // A triangular tip-speed profile integrates to half of peak speed × time.
  const duration = 2 * tipRadius * sweepAngle / speedMps;
  const tipFrequencyHz = geometry.strouhal * speedMps * 1000 / diameterMm;
  return {diameterMm, speedMps, duration, tipFrequencyHz, geometry};
}

function noiseGenerator(seed: number) {
  let state = ((seed >>> 0) ^ 0x9e3779b9) || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    // A zero-mean uniform deviate with variance one.
    return ((state >>> 0) / 0x100000000 - 0.5) * Math.sqrt(12);
  };
}

// A complex, noise-driven resonator. Each radius sets the half-power bandwidth.
// Initial random phases keep a short swing from inheriting a silent filter start.
function makeBand(noise: () => number) {
  const phase = (noise() / Math.sqrt(12) + 0.5) * twoPi;
  return {x: Math.SQRT2 * Math.cos(phase), y: Math.SQRT2 * Math.sin(phase), a: 1, b: 0, drive: 0, audibility: 1};
}

function tuneBand(band: ReturnType<typeof makeBand>, frequency: number, fractionalBandwidth: number, sampleRate: number) {
  const angle = twoPi * frequency / sampleRate;
  const radius = Math.exp(-0.5 * angle * fractionalBandwidth);
  // Keep harmonics above Nyquist out of low-rate project previews.
  band.audibility = Math.min(1, Math.max(0, (0.5 - frequency / sampleRate) * 10));
  band.a = radius * Math.cos(angle);
  band.b = radius * Math.sin(angle);
  band.drive = Math.sqrt(1 - radius * radius);
}

function tickBand(band: ReturnType<typeof makeBand>, whiteX: number, whiteY: number) {
  const previous = band.x;
  band.x = band.a * previous - band.b * band.y + band.drive * whiteX;
  band.y = band.b * previous + band.a * band.y + band.drive * whiteY;
  return band.x * band.audibility;
}

function makeSource(position: number, index: number, seed: number) {
  const noise = noiseGenerator(seed + Math.imul(index + 1, 0x85ebca6b));
  // Each station represents half of the adjacent spans (midpoint quadrature).
  const left = index ? (positions[index - 1] + position) / 2 : 0;
  const right = index + 1 < positions.length ? (positions[index + 1] + position) / 2 : geometry.rodLengthM;
  return {
    radius: geometry.armRadiusM + position,
    spanGain: Math.sqrt((right - left) / 0.135),
    noise, lift: makeBand(noise), drag: makeBand(noise), harmonic: makeBand(noise),
    brown: 0, wakeLow: 0, wakeHigh: 0, wakeAir: 0,
    monitorLow: 0, monitorAir: 0,
    brownAmount: 0, highpassAmount: 0, wakeAirAmount: 0, wakeCompensation: 0,
    dipoleGain: 0, wakeGain: 0, previousDipole: 0, previousWake: 0,
  };
}

function updateSource(source: ReturnType<typeof makeSource>, part: number, input: RodSwingParameters, sampleRate: number) {
  const rising = part <= 0.5;
  const tipSpeed = input.speedMps * 2 * (rising ? part : 1 - part);
  const fractionOfArc = rising ? 2 * part * part : 1 - 2 * (1 - part) * (1 - part);
  const angle = sweepAngle * (fractionOfArc - 0.5);
  const speed = tipSpeed * source.radius / tipRadius;
  const diameter = input.diameterMm / 1000;
  const reynolds = speed * diameter / viscosity;
  // Subcritical flow approximation St ≈ .20 over the audible part of this pass.
  const fundamental = Math.max(1, geometry.strouhal * speed / diameter);
  const bandwidth = (0.9797 + 4.624e-5 * reynolds) / 100; // Eq. 10, in fractional units.
  tuneBand(source.lift, fundamental, bandwidth, sampleRate);
  tuneBand(source.drag, 2 * fundamental, bandwidth, sampleRate);
  tuneBand(source.harmonic, 3 * fundamental, bandwidth, sampleRate);

  // Leaky integrated noise, high-passed at the local shedding frequency. Use
  // sample-rate-independent poles so a render at 44.1k and one at 48k agree in colour.
  const brownCorner = 65;
  source.brownAmount = -Math.expm1(-twoPi * brownCorner / sampleRate);
  source.highpassAmount = -Math.expm1(-twoPi * fundamental / sampleRate);
  // Smooth the top of the wake spectrum. This is an approximation for this
  // listening demo, calibrated against the broad shape of the reference passes.
  source.wakeAirAmount = -Math.expm1(-twoPi * Math.min(0.42 * sampleRate, 7 * fundamental) / sampleRate);
  source.wakeCompensation = Math.sqrt(sampleRate * (brownCorner + fundamental)) / (Math.sqrt(Math.PI) * brownCorner);

  // The mic sits above the point crossed by the tip at the centre of the arc.
  // Distances change along the rod. Absolute gain, arc and mixing are listening
  // calibration choices; levels are relative and are not calibrated SPL.
  const across = source.radius * Math.sin(angle);
  const inward = tipRadius - source.radius * Math.cos(angle);
  const distance = Math.hypot(geometry.micOffsetM, across, inward);
  const spreading = geometry.micOffsetM / distance;
  const relativeSpeed = speed / 16;
  const pressure = source.spanGain * spreading * Math.sqrt(diameter / 0.027) * relativeSpeed ** 3;
  // Pressure scales as sqrt(intensity): u³ for the dipoles, u⁴ for the wake.
  source.dipoleGain = pressure;
  source.wakeGain = pressure * relativeSpeed;
}

/** The player can crop the natural pass or leave silence after it. */
export function renderRodSwing(
  parameters: RodSwingParameters, sampleRate: number, seed = defaultRodSwingSeed,
  durationSeconds?: number, reserveOperations?: (operations: number) => void,
): Float32Array {
  const input = describeRodSwing(normalizeRodSwingParameters(parameters));
  const duration = durationSeconds ?? input.duration;
  if (!Number.isFinite(sampleRate) || sampleRate < 100 || sampleRate > 192000 ||
      !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff || !Number.isFinite(duration) || duration < 0)
    throw Error("error.renderBudget");
  const naturalFrames = Math.max(2, Math.round(input.duration * sampleRate));
  const frames = Math.min(naturalFrames, Math.round(duration * sampleRate));
  // Charge the three resonators and wake filter per station against the same
  // project-wide DSP budget used for physical impacts and programmed synths.
  // Low-speed shedding can sit below small speakers' useful range. Keep some
  // audible wake and lift the slow passes without normalizing them to fast ones.
  const slowBlend = (Math.max(0, 14 - input.speedMps) / 8) ** 2;
  const monitorGain = 10 ** (16 * slowBlend / 20);
  const monitorLowAmount = -Math.expm1(-twoPi * 170 / sampleRate);
  const monitorAirAmount = -Math.expm1(-twoPi * Math.min(1500, sampleRate * 0.42) / sampleRate);
  reserveOperations?.(frames * positions.length * (slowBlend ? 5 : 4));
  const samples = new Float32Array(frames);
  const sources = positions.map((position, index) => makeSource(position, index, seed));
  // At most 0.5ms between coefficient updates; smooth pressure within the block.
  const block = Math.max(1, Math.round(sampleRate / 2000));
  for (let first = 0; first < frames; first += block) {
    const end = Math.min(first + block, naturalFrames);
    const writeEnd = Math.min(end, frames);
    const progress = (end - 1) / (naturalFrames - 1);
    for (const source of sources) {
      updateSource(source, progress, input, sampleRate);
      const count = end - first;
      const dipoleStep = (source.dipoleGain - source.previousDipole) / count;
      const wakeStep = (source.wakeGain - source.previousWake) / count;
      for (let i = first; i < writeEnd; i++) {
        const white = source.noise();
        const quadrature = source.noise();
        const lift = tickBand(source.lift, white, quadrature);
        const drag = tickBand(source.drag, white, quadrature);
        const harmonic = tickBand(source.harmonic, white, quadrature);
        source.brown += source.brownAmount * (white - source.brown);
        source.wakeLow += source.highpassAmount * (source.brown - source.wakeLow);
        const high = source.brown - source.wakeLow;
        source.wakeHigh += source.highpassAmount * (high - source.wakeHigh);
        source.wakeAir += source.wakeAirAmount * (high - source.wakeHigh - source.wakeAir);
        const wake = source.wakeAir * source.wakeCompensation;
        source.previousDipole += dipoleStep;
        source.previousWake += wakeStep;
        let air = 0;
        if (slowBlend) {
          source.monitorLow += monitorLowAmount * (white - source.monitorLow);
          source.monitorAir += monitorAirAmount * (white - source.monitorLow - source.monitorAir);
          air = slowBlend * 0.7 * source.monitorAir;
        }
        samples[i] += 0.13 * (source.previousDipole * (0.68 * lift + 0.13 * drag + 0.16 * harmonic + air)
                            + source.previousWake * 0.38 * wake);
      }
      source.previousDipole = source.dipoleGain;
      source.previousWake = source.wakeGain;
    }
  }

  // Only very fast/loud peaks reach the soft knee.
  for (let i = 0; i < frames; i++) {
    if (slowBlend) samples[i] *= monitorGain;
    const level = Math.abs(samples[i]);
    if (level > 0.78) samples[i] = Math.sign(samples[i]) * (0.78 + 0.20 * Math.tanh((level - 0.78) / 0.20));
  }
  return samples;
}
