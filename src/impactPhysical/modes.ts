import {materialProfiles, woodProfile, type ImpactParameters} from './parameters';

export const maxFrequency = 8000;
export const twoPi = 2 * Math.PI;
export const pickup = [0.47, 0.55] as const;
const maxModes = 192;
const footprintRadiusM = 0.004;

function smooth(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

export function localFraction(p: ImpactParameters) {
  return Math.max(smooth((p.density * p.thicknessMm / 1000 - 25) / 160), smooth((p.thicknessMm - 15) / 85));
}

// A clamped axis uses sin(pi*x) sin(i*pi*x), with both displacement and
// slope zero at the ends. The integrals below give a one-term Rayleigh estimate.
function axisModes(size: number, hit: number, sensor: number, clamped: boolean) {
  const scale = (Math.PI / size) ** 2;
  const edgeShape = clamped ? Math.sin(Math.PI * hit) * Math.sin(Math.PI * sensor) : 1;
  return Array.from({length: maxModes}, (_, index) => {
    const i = index + 1;
    let grad = scale * i * i, curvature = grad ** 2, mass = 0.5;
    if (clamped) {
      const lo = (i - 1) ** 2, hi = (i + 1) ** 2;
      mass = i === 1 ? 3 / 8 : 1 / 4;
      grad = scale * (lo + hi) / (8 * mass);
      curvature = scale ** 2 * (lo ** 2 + hi ** 2) / (8 * mass);
    }
    return {grad, curvature, mass, shape: edgeShape * Math.sin(i * Math.PI * hit) * Math.sin(i * Math.PI * sensor)};
  });
}

export interface PlateMode {omega: number; weight: number; sigma: number}

export function plateModes(p: ImpactParameters, bandLimit: number): PlateMode[] {
  if (p.mounting === 'bonded') return [];
  const length = p.lengthMm / 1000, width = p.widthMm / 1000, h = p.thicknessMm / 1000;
  const wood = p.material === 'wood', clamped = p.mounting === 'clamped';
  const eL = p.youngGPa, eR = wood ? woodProfile.crossYoungGPa : eL;
  const scale = h ** 2 * 1e9 / (12 * p.density), denominator = 1 - p.poisson ** 2 * eR / eL;
  const dx = scale * eL / denominator, dy = scale * eR / denominator;
  const cross = wood ? scale * (p.poisson * eR / denominator + 2 * woodProfile.shearGPa) : dx;
  const shearGPa = wood ? woodProfile.shearGPa : eL / (2 * (1 + p.poisson));
  const shearSpeed2 = (5 / 6) * shearGPa * 1e9 / p.density;
  const shearBlend = smooth((h / Math.min(length, width) - 0.02) / 0.08);
  const x = axisModes(length, p.hitX, pickup[0], clamped);
  const y = axisModes(width, p.hitY, pickup[1], clamped);
  const mass = p.density * length * width * h;
  const radiation = 1 + localFraction(p) * 18 * length * width;
  const limit = twoPi * bandLimit;
  const lossFactor = materialProfiles[p.material].lossFactor;
  const modes: PlateMode[] = [];
  // At least m*n modes lie at or below (m,n), so this enumeration covers the
  // lowest maxModes candidates even for very long, narrow specimens.
  candidates: for (let m = 1; m <= maxModes; m++) {
    const a = x[m - 1];
    for (let n = 1; n <= Math.floor(maxModes / m); n++) {
      const b = y[n - 1], k2 = a.grad + b.grad;
      const mixed = cross * a.grad * b.grad;
      const bending = dx * a.curvature + 2 * mixed + dy * b.curvature;
      let omega = Math.sqrt(bending);
      if (shearBlend) omega /= Math.sqrt(1 + shearBlend * bending / (k2 * shearSpeed2));
      if (omega >= limit) {
        if (n === 1) break candidates;
        break;
      }
      const modalMass = mass * a.mass * b.mass;
      const weight = radiation * a.shape * b.shape * Math.exp(-0.5 * footprintRadiusM ** 2 * k2) / modalMass;
      const alongGrain = wood ? (dx * a.curvature + mixed) / bending : 1;
      const loss = wood ? alongGrain * lossFactor + (1 - alongGrain) * woodProfile.crossLossFactor : lossFactor;
      const jointLoss = clamped ? 11 + 0.003 * omega : 0;
      const sigma = 0.5 * (5 + 3e-8 * omega ** 2 + loss * omega + jointLoss) * p.damping;
      modes.push({omega, weight, sigma});
    }
  }
  return modes.sort((a, b) => a.omega - b.omega).slice(0, maxModes);
}
