import {materialProfiles, type ImpactParameters} from './parameters';
import {maxFrequency, pickup, twoPi} from './modes';

interface RadiationBand {
  frequency: number;
  decay60: number;
  gain: number;
  offset: number;
  frames: number;
}

// Broad local radiation of heavy panels. The bonded-wall paths approximate
// an absorbing substrate. Their band strengths and delays are model settings.
export function radiationBands(p: ImpactParameters, fraction: number, rate: number, frames: number, contactFrames: number) {
  const bands: RadiationBand[] = [];
  if (!fraction) return bands;
  const speed = Math.sqrt(p.youngGPa * (p.material === 'wood' ? 0.043 : 1) * 1e9 / p.density);
  const color = Math.max(0.47, Math.min(1.65, (speed / 3573) ** 0.45));
  const mobility = Math.max(0.35, Math.min(2.2, (8.4e6 / (speed * p.density)) ** 0.45));
  const distance = Math.hypot((p.hitX - pickup[0]) * p.lengthMm / 1000, (p.hitY - pickup[1]) * p.widthMm / 1000);
  const level = 4.4 * fraction * mobility / Math.sqrt(1 + (distance / 1.2) ** 2);
  const losses = Math.sqrt(p.damping) * (1 + 12 * materialProfiles[p.material].lossFactor);
  function band(hz: number, time: number, amplitude: number, delay = 0) {
    const frequency = hz * color;
    if (frequency >= Math.min(maxFrequency, rate * 0.44)) return;
    const offset = Math.round(delay * rate), decay60 = time / losses;
    const count = Math.min(frames - offset, contactFrames + Math.ceil(2.3 * decay60 * rate));
    if (count > 0) bands.push({frequency, decay60, gain: level * amplitude, offset, frames: count});
  }
  band(335, .030, .013); band(680, .020, .009); band(1230, .013, .017);
  band(2090, .009, .022); band(3480, .006, .016); band(5200, .004, .010);
  let seed = 0x3a9d45e1;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < 28; i++) {
    const hz = 440 * (5700 / 440) ** ((i + random()) / 28);
    const delay = .0002 + .0037 * random() ** 1.8;
    band(hz, .006 + .006 * random(), .0055 * (2 * random() - 1), delay);
  }
  if (p.mounting === 'bonded') {
    const depthScale = (0.225 / (0.045 + p.thicknessMm / 1000)) ** 0.18;
    band(155 * depthScale, .091, .028);
    band(310 * depthScale, .055, .017, .0004);
    band(570 * depthScale, .027, -.009, .0011);
  }
  return bands;
}

export function addRadiation(out: Float32Array, bands: RadiationBand[], force: number, contactSamples: number, rate: number) {
  if (!bands.length) return;
  const drive = new Float64Array(Math.min(out.length, Math.ceil(contactSamples)));
  let previous = 0;
  for (let i = 0; i < drive.length; i++) {
    const area = 0.5 * (1 - Math.cos(Math.PI * Math.min(1, (i + 1) / contactSamples)));
    drive[i] = (area - previous) * force;
    previous = area;
  }
  for (const {frequency, decay60, gain, offset, frames} of bands) {
    const phase = twoPi * frequency / rate, r = Math.exp(-Math.log(1000) / (decay60 * rate));
    const c1 = 2 * r * Math.cos(phase), c2 = -r * r, scale = gain * r * Math.sin(phase);
    let last = 0, older = 0;
    for (let i = 0; i < frames; i++) {
      const y = c1 * last + c2 * older + (i < drive.length ? scale * drive[i] : 0);
      out[i + offset] += y;
      older = last; last = y;
    }
  }
}

const reflections = [[6.7, .24, 6100], [12.8, .18, 4700], [21.3, .13, 3600],
  [34.5, .09, 2800], [50.2, .06, 2200], [72.1, .035, 1650]] as const;
export function addRoom(out: Float32Array, amount: number, rate: number) {
  if (!amount) return;
  const wet = new Float32Array(out.length);
  for (const [ms, gain, cutoff] of reflections) {
    const delay = Math.round(ms * rate / 1000), mix = 1 - Math.exp(-twoPi * cutoff / rate);
    let low = 0;
    for (let i = 0; i < out.length - delay; i++) {
      low += mix * (out[i] - low);
      wet[i + delay] += low * gain;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] += amount * wet[i];
}
