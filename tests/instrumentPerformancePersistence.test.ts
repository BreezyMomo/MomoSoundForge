import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { emptyScore, importNoteEvents, MAX_NOTE_EVENT_FILE_BYTES, MAX_SCORE_NOTES, renderScore, validateScore, type Instrument, type InstrumentPad, type NoteEvent } from '../src/instruments';
import { editNote } from '../src/noteEditing';
import { sealResource, openResourceGraph } from '../src/resourceGraph';
import { packProject, unpackProject, packResource, unpackResource } from '../src/resourcePackage';
import { bindDefinition, definitionProject, noteTrackDefinition, parseDefinition, remapDrumNotes, type InstrumentDefinition } from '../src/soundDefinitions';
import { resourceFromDefinition, resourceFromProject } from '../src/soundResources';
import { authoredSynth, BASIC_SYNTH } from '../src/synthesizers';
import { prepareScEngine } from '../src/supercollider/runtime';
import { bundledEntries } from '../src/bundledLibrary';
import { getInstrumentPads } from '../src/instrumentPads';

function kit(synth = BASIC_SYNTH) {
  const d = noteTrackDefinition(synth);
  const pads: InstrumentPad[] = [
    { id: 'kick', midi: 36, name: 'My kick', names: { zh: '底鼓', en: 'Kick' } },
    { id: 'tom', midi: 41, name: 'My tom' },
  ];
  d.instrument.performance = { kind: 'drums', pads };
  d.instrument.regions = pads.map(({ id, midi }) => ({
    ...d.instrument.regions[0], id, rootMidi: midi, keyLow: midi, keyHigh: midi, fixedPitch: true,
  }));
  return d;
}
const seal = (d: InstrumentDefinition) => sealResource(resourceFromDefinition(d), async () => {});

describe('instrument performance definitions', () => {
  it('preserves editable kit names, mappings and unbound pads through resource and project packages', async () => {
    const d = kit();
    d.instrument.regions.pop();
    const resource = await unpackResource(await packResource(resourceFromDefinition(d)));
    expect((resource.payload as InstrumentDefinition).instrument.performance).toEqual(d.instrument.performance);
    const project = await unpackProject(await packProject(definitionProject(d, true)));
    expect(project.inputs[0].player.score!.instruments[0].performance).toEqual(d.instrument.performance);

    const settings = { strings: [40, 45, 50], routing: { name: 'Bridge', regions: [], id: 'x', articulationNames: 3 },
      extras: { schema: 'momo.audio-reference/v1', channels: [1], sampleRate: 8000, id: 'custom' } };
    d.instrument.performance = { kind: 'future-playing-surface', settings };
    const graph = await seal(d);
    expect((await openResourceGraph(graph)).resource.payload).toMatchObject({ instrument: { performance: d.instrument.performance } });
    expect(Object.keys(graph.annotations).some(path => path.includes('/settings'))).toBe(false);
    settings.routing.name = 'Neck';
    expect((await seal(d)).root).not.toBe(graph.root);
    graph.annotations['/instrument/performance/settings/routing'] = { source: 'foo' };
    await expect(openResourceGraph(graph)).rejects.toThrow('resources.invalid');
  });

  it('keeps pad labels outside identity while protecting the stable pad-to-note mapping', async () => {
    const d = kit(), original = await seal(d);
    const pad = d.instrument.performance!.pads![0];
    pad.name = 'Custom kick';
    pad.names = { zh: '重底鼓', en: 'Heavy kick' };
    const renamed = await seal(d);
    expect(renamed.root).toBe(original.root);
    expect((await openResourceGraph(renamed)).resource.payload).toMatchObject({ instrument: { performance: d.instrument.performance } });
    pad.id = 'changed-assignment';
    expect((await seal(d)).root).not.toBe(original.root);
    renamed.annotations[''] = { ...renamed.annotations[''], names: pad.names };
    await expect(openResourceGraph(renamed)).rejects.toThrow('resources.invalid');
  });

  it('rejects malformed pad bindings and unreachable mapped keys', () => {
    const d = kit(), pads = d.instrument.performance!.pads!;
    for (const replacement of [
      [], [pads[0], { ...pads[1], id: pads[0].id }], [pads[0], { ...pads[1], midi: 36 }],
      [{ ...pads[0], midi: 128 }], [{ ...pads[0], name: ' ' }],
      [{ ...pads[0], names: { zh: '鼓', en: '' } }], [pads[0]],
    ]) {
      expect(() => parseDefinition({ ...d, instrument: { ...d.instrument, performance: { kind: 'drums', pads: replacement } } })).toThrow();
    }
    d.instrument.regions[0].keyHigh++;
    expect(() => parseDefinition(d)).toThrow();
  });

  it.each([
    [], { value: Infinity }, { value: 'x'.repeat(513) }, { values: Array(129).fill(0) },
    { values: Array(40).fill('x'.repeat(500)) }, { nested: JSON.parse('{"__proto__":true}') },
    { nested: Array.from({length: 10}).reduce(value => [value], 0 as unknown) },
  ])('rejects invalid or excessive mode-specific settings (%#)', settings => {
    const d = kit();
    expect(() => parseDefinition({ ...d, instrument: { ...d.instrument, performance: { kind: 'new-mode', settings } } })).toThrow();
  });

  it('remaps a used drum by stable ID and keeps simultaneous parts and performance intact', () => {
    const source = kit(), dest = kit(), project = definitionProject(source, true);
    const layer = project.inputs[0], score = layer.player.score!;
    const other = structuredClone(source.instrument);
    other.id = 'other-kit';
    score.instruments.push(other);
    score.notes.push({ ...score.notes[0], id: 'other-hit', instrumentId: other.id });
    const before = structuredClone(score);
    const pad = dest.instrument.performance!.pads![0];
    pad.midi = 0;
    pad.name = 'Renamed by user';
    Object.assign(dest.instrument.regions[0], { keyLow: 0, keyHigh: 0, rootMidi: 0 });
    const bound = bindDefinition(project, layer.id, dest, source.instrument.id).inputs[0].player.score!;
    expect(bound.notes).toEqual([
      { ...before.notes[0], instrumentId: dest.instrument.id, midi: 0 },
      before.notes[1],
    ]);
    expect(score).toEqual(before);

    // A different piece at the very same MIDI must never silently substitute for the intended one.
    pad.midi = 36;
    Object.assign(dest.instrument.regions[0], { keyLow: 36, keyHigh: 36, rootMidi: 36 });
    dest.instrument.performance!.pads![0].id = 'clap';
    expect(() => bindDefinition(project, layer.id, dest, source.instrument.id)).toThrow('definition.missingDrumPiece');
    expect(() => remapDrumNotes(score.notes, source.instrument, dest.instrument)).toThrow('definition.missingDrumPiece');
    expect(score).toEqual(before);
  });

  it('requires a sound source for every used destination pad while allowing unused pieces to differ', () => {
    const old = kit(), next = kit(), project = definitionProject(old, true);
    const layer = project.inputs[0];
    next.instrument.regions.pop();
    expect(() => bindDefinition(project, layer.id, next)).not.toThrow();
    next.instrument.performance!.pads!.pop();
    expect(() => bindDefinition(project, layer.id, next)).not.toThrow();
    layer.player.score!.notes[0].midi = 41;
    expect(() => bindDefinition(project, layer.id, next)).toThrow('definition.missingDrumPiece');
    next.instrument.performance!.pads!.push({ id: 'tom', midi: 41, name: 'Unassigned tom' });
    expect(() => bindDefinition(project, layer.id, next)).toThrow('definition.missingDrumPiece');
  });
});

describe('fixed-pitch drum synths', () => {
  beforeAll(() => prepareScEngine(async () => Uint8Array.from(
    await readFile('node_modules/supersonic-scsynth-core/wasm/clockwork-scsynth.wasm'),
  ).buffer));
  const sc = authoredSynth(String.raw`SynthDef(\tone, { |out=0, freq=220| Out.ar(out, Pan2.ar(SinOsc.ar(freq)*0.3)); }).add;`, 'Test tone', 'test-tone');
  function play(instrument: Instrument, midi: number, articulation = 'normal') {
    const note = { id: 'hit', instrumentId: instrument.id, midi, start: 0, duration: 0.2, velocity: 90, articulation };
    return renderScore({ ...emptyScore(), instruments: [instrument], notes: [note] }, {}, 0.2, 16000, 51).left;
  }
  it.each([BASIC_SYNTH, sc])('plays the authored tuning at every fixed pad for $algorithm', synth => {
    const { instrument } = kit(synth);
    const fixed = play(instrument, 36);
    expect(fixed.some(sample => Math.abs(sample) > .01)).toBe(true);
    expect(play(instrument, 41)).toEqual(fixed);
    delete instrument.performance;
    expect(play(instrument, 36)).toEqual(fixed);
    // Unfixed regions on an ordinary keyboard continue to follow the played pitch.
    for (const region of instrument.regions) delete region.fixedPitch;
    expect(play(instrument, 36)).not.toEqual(play(instrument, 41));
  });

  it('keeps the same kit audio when an existing drum instrument first acquires explicit pads', async () => {
    const entry = bundledEntries.find(e => e.id === 'sc-acoustic-style-drum-kit')!;
    const { instrument: released } = (await entry.load(false)).payload as InstrumentDefinition;
    // Older kits identified pads through their original fixed-pitch synth voices.
    const instrument = { ...released, performance: undefined, regions: released.regions.filter(region => region.synth) };
    const pads = getInstrumentPads(instrument);
    expect(pads).toHaveLength(8);
    expect(getInstrumentPads(released).map(pad => pad.id)).toEqual(pads.map(pad => pad.id));
    const explicit = { ...instrument, performance: released.performance };
    for (const region of instrument.regions.filter(r => r.synth)) {
      const original = play(instrument, region.keyLow, region.articulation);
      expect(original.some(value => value !== 0)).toBe(true);
      expect(play(explicit, region.keyLow, region.articulation)).toEqual(original);
    }
    // These stock programs use literal frequencies. A user's pitch-responsive edit
    // of the same drum must also survive the first change to the pad list.
    const region = instrument.regions.find(r => r.synth)!;
    region.synth = { ...sc, name: region.synth!.name, id: region.synth!.id };
    expect(getInstrumentPads(instrument)).toEqual(pads);
    expect(play(explicit, region.keyLow, region.articulation)).toEqual(play(instrument, region.keyLow, region.articulation));
  });
});

describe('per-action performance data', () => {
  it('preserves a string action on edit, exchange and complete project reopen, including identity-bearing names', async () => {
    const project = definitionProject(kit(), true);
    const score = project.inputs[0].player.score!;
    score.instruments[0].performance = { kind: 'fretted-strings', settings: { tuning: [40, 45] } };
    const data = {
      string: 2, fret: 3, stroke: 'up', bend: [{ beat: 0, cents: 0 }, { beat: .5, cents: 35 }],
      gesture: { name: 'pluck', id: 'finger-1', schema: 'momo.audio-reference/v1', channels: [1], sampleRate: 8000, regions: [] },
    };
    score.notes[0].performanceData = data;
    score.notes[0] = editNote(score.notes[0], 'resize', .5, 0, score.bpm, .25);
    const exchange = JSON.parse(JSON.stringify({ schema: 'momo.note-events/v1', bpm: score.bpm, notes: score.notes }));
    const imported = importNoteEvents(exchange, score, '', '');
    exchange.notes[0].performanceData.gesture.name = 'unrelated edit';
    expect(imported.notes[0].performanceData).toEqual(data);
    const reopened = await unpackProject(await packProject(project));
    expect(reopened.inputs[0].player.score!.notes[0]).toEqual(imported.notes[0]);

    const graph = () => sealResource(resourceFromProject(project), async () => { throw Error('unexpected recording'); });
    const original = await graph();
    expect(Object.keys(original.annotations).some(path => path.includes('/performanceData'))).toBe(false);
    data.gesture.name = 'mute';
    expect((await graph()).root).not.toBe(original.root);
  });

  it('accepts dense exported scores within the exchange file budget', () => {
    const score = definitionProject(kit(), true).inputs[0].player.score!;
    const data = { actions: Array.from({ length: 39 }, () => ({ control: 'aftertouch', value: .75 })) };
    score.notes = Array.from({ length: MAX_SCORE_NOTES }, (_, i) => ({ ...score.notes[0], id: String(i), performanceData: data }));
    const json = JSON.stringify({ schema: 'momo.note-events/v1', bpm: score.bpm, notes: score.notes }, null, 2);
    const bytes = new TextEncoder().encode(json).length;
    expect(bytes).toBeGreaterThan(256 * 1024);
    expect(bytes).toBeLessThan(MAX_NOTE_EVENT_FILE_BYTES);
    expect(importNoteEvents(JSON.parse(json), score, '', '').notes).toEqual(score.notes);
  });

  it.each([
    null, [], { value: Infinity }, { values: Array(127).fill(0) },
    { values: Array(8).fill('x'.repeat(350)) }, { chain: [[[[[[[1]]]]]]] },
    JSON.parse('{"prototype":4}'),
  ])('rejects invalid per-event data on native score and note-file import (%#)', invalid => {
    const project = definitionProject(kit(), true), score = project.inputs[0].player.score!;
    score.notes[0].performanceData = invalid as NoteEvent['performanceData'];
    expect(() => validateScore(score, project.assets)).toThrow('score.invalid');
    expect(() => importNoteEvents({ schema: 'momo.note-events/v1', bpm: score.bpm, notes: score.notes }, score, '', '')).toThrow('score.invalid');
  });
});
