import {describe, expect, it} from 'vitest';
import {
  defaultImpactParameters, impactContactMs, isImpactParameters, renderImpact,
  setImpactMaterial, setImpactPreset, setImpactStriker,
} from '../src/impactPhysical';

describe('physical impact source', () => {
  const plate = defaultImpactParameters();
  const wood = {...setImpactStriker(setImpactMaterial(plate, 'wood'), 'wood'), mounting: 'clamped' as const};
  const wall = {...setImpactStriker(setImpactPreset(plate, 'wall'), 'rubber'), room: 0.3};

  // Samples from the independently rendered 48 kHz impact workbench, including
  // the analytic pulse, anisotropic edge conditions, bonded-wall path and room.
  it.each([
    {params: plate, ms: 0.04485985697, values: [-0.071617201, -0.266003609, 0.739727855, 0.109031647, -0.143884003]},
    {params: wood, ms: 0.38077756695, values: [0.034240764, 0.408899933, -0.038352165, -0.195342064, -0.036486108]},
    {params: wall, ms: 2.49077337699, values: [0.000676134, 0.024566758, 0.057001255, 0.000082530, 0.000029318]},
  ])('matches $params.material / $params.mounting workbench impulse', ({params, ms, values}) => {
    expect(impactContactMs(params)).toBeCloseTo(ms, 9);
    const samples = renderImpact(params, 48000);
    expect(samples.length).toBe(144000);
    [4, 32, 409, 1801, 5446].forEach((frame, index) => expect(samples[frame]).toBeCloseTo(values[index], 6));
  });

  it('rejects invalid inputs and lets the project refuse the predicted computation before synthesis', () => {
    expect(isImpactParameters({...plate, thicknessMm: 10000})).toBe(false);
    expect(isImpactParameters({...plate, youngGPa: NaN})).toBe(false);
    expect(isImpactParameters({...plate, material: '__proto__'})).toBe(false);
    expect(isImpactParameters({...plate, force: '1'})).toBe(false);
    expect(isImpactParameters({...plate, extra: [1, 2, 3]})).toBe(false);
    expect(() => renderImpact(plate, Infinity)).toThrow();
    let charged = 0;
    expect(() => renderImpact(plate, 48000, 3, count => {
      charged = count;
      throw Error('test budget exhausted');
    })).toThrow('test budget exhausted');
    expect(charged).toBeGreaterThan(144000);
  });

  it('preserves fixed contact time, deterministic scattered arrivals and silent zero-force strikes', () => {
    expect(impactContactMs({...wall, contactMode: 'fixed', contactMs: 4})).toBe(4);
    const a = renderImpact(wall, 16000, 0.08), b = renderImpact(wall, 16000, 0.08);
    expect(a.some(value => value !== 0)).toBe(true);
    expect(a).toEqual(b);
    expect(renderImpact({...plate, force: 0}, 100, 10)).toEqual(new Float32Array(300));
  });
});
