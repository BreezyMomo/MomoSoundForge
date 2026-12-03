import {impactContactMs, isImpactParameters, unitImpulseNs, type ImpactParameters} from './parameters';
import {localFraction, maxFrequency, plateModes} from './modes';
import {addRadiation, addRoom, radiationBands} from './radiation';

export const impactDurationSeconds = 3;

// The same half-sine contact impulse drives each mode. During contact the
// analytically forced sinusoid is added once after summing the free responses.
// The delayed response begins at the exact contact end, between samples.
export function renderImpact(
  p: ImpactParameters,
  sampleRate: number,
  durationSeconds = impactDurationSeconds,
  reserveOperations?: (operations: number) => void,
): Float32Array {
  if (!isImpactParameters(p) || !Number.isFinite(sampleRate) || sampleRate < 100 || sampleRate > 192000 ||
      !Number.isFinite(durationSeconds) || durationSeconds < 0) throw Error('error.renderBudget');
  const frames = Math.ceil(Math.min(durationSeconds, impactDurationSeconds) * sampleRate);
  const impulse = unitImpulseNs * p.force;
  if (!frames || !impulse) {
    reserveOperations?.(frames);
    return new Float32Array(frames);
  }

  const contactMs = impactContactMs(p), contactSeconds = contactMs / 1000;
  const contactFrames = Math.min(frames, Math.ceil(sampleRate * contactSeconds));
  const allModes = plateModes(p, Math.min(maxFrequency, sampleRate * 0.46));
  const nearField = allModes.length ? localFraction(p) : 1;
  const edge = p.hitX === 0 || p.hitX === 1 || p.hitY === 0 || p.hitY === 1;
  const modes = (edge ? [] : allModes.filter(mode => Math.abs(mode.weight) >= 1e-10)).map(mode => {
    const {omega, sigma} = mode;
    const wdSquared = omega ** 2 - sigma ** 2;
    const wd = Math.sqrt(Math.abs(wdSquared));
    const decay = wdSquared >= 0 ? sigma : omega ** 2 / (sigma + wd);
    // Beyond seventeen time constants the mode has decayed by ~148 dB.
    const end = Math.min(frames, contactFrames + Math.ceil(17 * sampleRate / decay));
    return {...mode, wdSquared, wd, end};
  });
  const bands = radiationBands(p, nearField, sampleRate, frames, contactFrames);
  const operations = frames * (p.room ? 9 : 2) + contactFrames * 2 +
    modes.reduce((sum, mode) => sum + mode.end, 0) + bands.reduce((sum, band) => sum + band.frames, 0);
  reserveOperations?.(operations);
  const out = new Float32Array(frames);
  const driveFrequency = Math.PI / contactSeconds;
  let drivenCos = 0, drivenSin = 0;

  for (const {omega, sigma, wdSquared, wd, weight, end} of modes) {
    const r = Math.exp(-sigma / sampleRate), theta = wd / sampleRate;
    const cosine = wdSquared >= 0 ? Math.cos(theta) : Math.cosh(theta);
    const sineOverWd = wd === 0 ? 1 / sampleRate : (wdSquared > 0 ? Math.sin(theta) : Math.sinh(theta)) / wd;
    const feedback1 = 2 * r * cosine, feedback2 = -(r ** 2);
    const detuning = omega ** 2 - driveFrequency ** 2;
    const scale = 2.6 * impulse * weight * driveFrequency ** 2 /
      (2 * (detuning ** 2 + (2 * sigma * driveFrequency) ** 2));
    const cosAmp = scale * detuning, sinAmp = scale * 2 * sigma * driveFrequency;
    const freeCos = -cosAmp, freeSin = -driveFrequency * sinAmp - sigma * cosAmp;
    drivenCos += cosAmp; drivenSin += sinAmp;
    let curr = freeCos, next = r * (freeCos * cosine + freeSin * sineOverWd), i = 0;
    for (; i < contactFrames; i++) {
      out[i] += curr;
      const following = feedback1 * next + feedback2 * curr;
      curr = next; next = following;
    }
    function freeAt(t: number) {
      const phase = wd * t;
      const c = wdSquared >= 0 ? Math.cos(phase) : Math.cosh(phase);
      const s = wd === 0 ? t : (wdSquared > 0 ? Math.sin(phase) : Math.sinh(phase)) / wd;
      return Math.exp(-sigma * t) * (freeCos * c + freeSin * s);
    }
    if (i < frames) {
      const sinceEnd = i / sampleRate - contactSeconds;
      curr += freeAt(sinceEnd);
      next += freeAt(sinceEnd + 1 / sampleRate);
    }
    for (; i < end; i++) {
      out[i] += curr;
      const following = feedback1 * next + feedback2 * curr;
      curr = next; next = following;
    }
  }
  for (let i = 0; i < contactFrames; i++) {
    const phase = driveFrequency * i / sampleRate;
    out[i] += drivenCos * Math.cos(phase) + drivenSin * Math.sin(phase);
  }
  addRadiation(out, bands, p.force, contactMs * sampleRate / 1000, sampleRate);
  addRoom(out, p.room, sampleRate);

  const naturalFrames = Math.ceil(impactDurationSeconds * sampleRate), releaseFrames = Math.round(0.05 * sampleRate);
  for (let i = naturalFrames - releaseFrames; i < frames; i++) out[i] *= (naturalFrames - 1 - i) / releaseFrames;
  let peak = 0;
  for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0.92) {
    const gain = 0.92 / peak;
    for (let i = 0; i < frames; i++) out[i] *= gain;
  }
  return out;
}
