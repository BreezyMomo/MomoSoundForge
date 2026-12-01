import { expect, it } from 'vitest';
import { addDrumPad, bindDrumPadSource, removeDrumPad, renameDrumPad } from '../src/drumPadEditing';
import { encodeSamples } from '../src/model';
import { BASIC_SYNTH } from '../src/synthesizers';
import { parseDefinition, type InstrumentDefinition } from '../src/soundDefinitions';
import { getPerformanceEditor } from '../src/performanceEditors';
import { bindInstrumentNote } from '../src/instrumentMapping';

function kit(): InstrumentDefinition {
  return {
    schema: 'momo.instrument/v1',
    instrument: {
      id: 'kit', name: 'My kit', keyRange: { low: 36, high: 36 },
      performance: { kind: 'drums', settings: { bank: 'A' }, pads: [{ id: 'kick', midi: 36, name: 'Kick', names: { zh: '底鼓', en: 'Kick' } }] },
      regions: [],
    }, assets: {},
  };
}

it('preserves pad identity on rename and maps a new pad without altering other pieces', () => {
  let d = bindDrumPadSource(kit(), 36, { type: 'synth', synth: BASIC_SYNTH });
  const original = structuredClone(d);
  d = renameDrumPad(d, 'kick', 'Metal');
  expect(d.instrument.performance!.pads![0]).toEqual({ id: 'kick', midi: 36, name: 'Metal' });
  d = addDrumPad(d, 'New piece');
  const second = d.instrument.performance!.pads![1];
  expect(second.id).not.toBe('kick');
  expect(second.midi).toBe(37);
  expect(d.instrument.regions).toEqual(original.instrument.regions);
  d.assets.hit = { id: 'hit', name: 'Hit', sampleRate: 8000, channels: [encodeSamples(new Float32Array([0, .2, 0]))] };
  d = bindDrumPadSource(d, second.midi, { type: 'recording', assetId: 'hit', rootMidi: 72 });
  expect(d.instrument.regions[1]).toMatchObject({ keyLow: 37, keyHigh: 37, assetId: 'hit', fixedPitch: true, playback: 'one-shot' });
  expect(d.instrument.regions[0]).toEqual(original.instrument.regions[0]);
  expect(parseDefinition(d)).toMatchObject({instrument: {performance: d.instrument.performance}});
  d = removeDrumPad(d, second.id);
  expect(d.assets).toEqual({});
  expect(d.instrument.regions).toEqual(original.instrument.regions);
  expect(d.instrument.performance!.pads!.map(pad => pad.id)).toEqual(['kick']);
  expect(d.instrument.performance!.settings).toEqual({ bank: 'A' });
});

it('keeps unknown editor settings and pad names when editing a source through the pitch fallback', () => {
  const d = kit();
  d.instrument.performance!.kind = 'external-kit';
  const metadata = structuredClone(d.instrument.performance);
  expect(getPerformanceEditor(d.instrument).layout).toEqual('pitch');
  const next = bindInstrumentNote(d, 36, { type: 'synth', synth: BASIC_SYNTH });
  expect(next.instrument.performance).toEqual(metadata);
});

it('replaces a single velocity layer, then removes all the mappings of a deleted piece', () => {
  let d = bindDrumPadSource(kit(), 36, { type: 'synth', synth: BASIC_SYNTH });
  const soft = { ...d.instrument.regions[0], id: 'soft', velocityHigh: 62 };
  const hard = { ...soft, id: 'hard', velocityLow: 63, velocityHigh: 127 };
  d.instrument.regions = [soft, hard];
  d = bindDrumPadSource(d, 36, { type: 'synth', synth: { ...BASIC_SYNTH, name: 'Hard hit' } }, 'hard');
  expect(d.instrument.regions[0]).toEqual(soft);
  expect(d.instrument.regions[1]).toMatchObject({ id: 'hard', velocityLow: 63, synth: { name: 'Hard hit' } });
  d = addDrumPad(d, 'Rim');
  const reduced = removeDrumPad(d, 'kick');
  expect(reduced.instrument.regions).toEqual([]);
  expect(reduced.instrument.performance!.pads!.map(pad => pad.name)).toEqual(['Rim']);
  expect(() => bindDrumPadSource(reduced, 36, { type: 'synth', synth: BASIC_SYNTH })).toThrow('error.scopeChanged');
});
