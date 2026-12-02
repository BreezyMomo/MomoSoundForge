import { describe, expect, it } from 'vitest';
import { encodeSamples, type SampleAsset } from '../src/model';
import { emptyScore, noteEndSeconds, renderScore, requiredScoreAssets, validateScore, type SampleRegion, type Score } from '../src/instruments';
import { gestureReader, validSampleGesture, type SampleGesture } from '../src/sampleGesture';
import { definitionProject } from '../src/soundDefinitions';
import { packProject, unpackProject } from '../src/resourcePackage';
import { prepareProjectSamples } from '../src/prepareSamples';

const sampleRate = 44100;
const original = Float32Array.from({length: 10000}, (_, i) => .06 + .22 * Math.sin(i * .071) + .16 * Math.cos(i * .63));
const gesture: SampleGesture = {
  sampleRate: 32000, frames: 900, offset: 23, dc: .06, fadeIn: 15, fadeOut: 140,
  grains: {hop: 128, starts: [0, 115, 240, 430, 550, 630, 710, 900]},
  pitch: [[0, 0], [450, 480], [899, 990]], gain: [[0, 1], [150, .57], [899, .84]],
};
const region: SampleRegion = {
  id: 'gesture', assetId: 'take', rootMidi: 60, keyLow: 24, keyHigh: 84, velocityLow: 1, velocityHigh: 127,
  articulation: 'normal', tuneCents: 0, gainDb: 0, roundRobin: 0, releaseSeconds: .03, playback: 'one-shot', gesture,
};
const instrument = {id: 'strings', name: 'Strings', regions: [region]};
const note = {id: 'pluck', instrumentId: instrument.id, midi: 60, velocity: 110, start: 0, duration: .02, articulation: 'normal'};
const score: Score = {...emptyScore(), bpm: 60, instruments: [instrument], notes: [note]};
const asset: SampleAsset = { id: 'take', name: 'Unmodified take', sampleRate, channels: [encodeSamples(original)] };
const assets = {take: asset};

describe('authored sample gestures', () => {
  it('reconstructs a polyphase-resampled, stretched and bent take at fractional positions', () => {
    const read = gestureReader(original, sampleRate, gesture);
    // Reference from scipy.signal.resample_poly and a 50% overlapped sine-squared grain window.
    const probes = [1, 5, 14, 168.12, 255.8, 365, 520.25, 831.7, 895.4];
    const expected = [.005323659, .114736984, -.093286921, .030571196, .146309352, .136916954, -.031400605, -.089596379, -.000183052];
    probes.forEach((p, i) => expect(read(p)).toBeCloseTo(expected[i], 7));
    expect(read(-1)).toBe(0);
    expect(read(gesture.frames + 1)).toBe(0);
  });

  it('validates source boundaries, point budgets and ordered control curves', () => {
    expect(validSampleGesture(gesture, original.length, sampleRate)).toBe(true);
    for (const invalid of [
      {...gesture, frames: Infinity}, {...gesture, offset: original.length},
      {...gesture, dc: NaN}, {...gesture, grains: {hop: 128, starts: [0, 100000]}},
      {...gesture, pitch: [[3, 5], [4, 1]]}, {...gesture, gain: [[2, 1], [2, .5]]},
      {...gesture, gain: Array.from({length: 1025}, (_, i) => [i, 1])},
    ]) expect(validSampleGesture(invalid as SampleGesture, original.length, sampleRate)).toBe(false);
  });

  it('embeds the original recording, preserves the gesture and plays identically after reopening', async () => {
    validateScore(score, assets);
    expect(requiredScoreAssets(score, assets, 1).get('take')).toBe(original.length);
    expect(noteEndSeconds(note, region, assets, 60)).toBe(gesture.frames / gesture.sampleRate);
    const before = renderScore(score, assets, .1, 48000, 1).left;
    expect(before.some(value => value > .01)).toBe(true);
    const project = definitionProject({schema: 'momo.instrument/v1', instrument, assets}, true);
    project.inputs[0].player.score = score;
    const reopened = await unpackProject(await packProject(project));
    const prepared = await prepareProjectSamples(reopened);
    const reopenedScore = prepared.inputs[0].player.score!;
    expect(reopenedScore.instruments[0].regions[0].gesture).toEqual(gesture);
    expect(renderScore(reopenedScore, prepared.assets, .1, 48000, 1).left).toEqual(before);
  });
});
