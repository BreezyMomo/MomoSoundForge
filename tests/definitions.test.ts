import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { BASIC_SYNTH, parseSynth } from "../src/synthesizers";
import { bindDefinition, definitionProject, parseDefinition, type InstrumentDefinition } from "../src/soundDefinitions";
import { encodeSamples, parseProject, projectDocument } from "../src/model";
import { renderProject } from "../src/engine";
import { listDefinitions, loadDefinition, saveDefinition } from "../src/definitionStorage";
import { DEFAULT_EFFECTS } from "../src/advanced";
import { resourceFromDefinition, parseResource, resourceProject } from '../src/soundResources';
import { selectRegion, scoreIssues } from '../src/instruments';
import { libraryAudioCache } from '../src/libraryAudition';
beforeEach(() => vi.stubGlobal("indexedDB", new IDBFactory()));
afterEach(() => vi.unstubAllGlobals());
const instrument = (): InstrumentDefinition => ({ schema: "momo.instrument/v1",
  instrument: { id: "keys", name: "Keys", regions: [{ id: "r", assetId: "wave", rootMidi: 60,
    keyLow: 48, keyHigh: 72, velocityLow: 1, velocityHigh: 127, articulation: "sustain", roundRobin: 0,
    tuneCents: 0, gainDb: 0, releaseSeconds: 0.1 }] },
  assets: { wave: { id: "wave", name: "recording", sampleRate: 8000,
    channels: [encodeSamples(Float32Array.from({ length: 8000 }, (_, i) => Math.sin(i * 0.2) * 0.2))] } },
});
it("uses a mapped catalogue demo only for audition, with a fallback after mapping edits", () => {
  const resource = resourceFromDefinition(instrument());
  const audition = { midi: 65, velocity: 84, articulation: 'sustain', slide: -400 };
  const demo = parseResource({...resource, audition});
  expect(resourceProject(demo).inputs[0].player.score!.notes).toEqual([]);
  expect(resourceProject(demo,true).inputs[0].player.score!.notes[0]).toMatchObject({
    midi: 65, velocity: 84, expression: {slide: -400},
  });
  const stale = {...demo, audition: {...audition, midi: 90}};
  expect(resourceProject(stale,true).inputs[0].player.score!.notes[0]).toEqual(
    resourceProject(resource,true).inputs[0].player.score!.notes[0]);
  for (const invalid of [{midi: 128}, {velocity: 0}, {velocity: 0.5}, {slide: NaN}, {slide: -1201},
    {articulation: ' '}, {articulation: 'x'.repeat(61)}, {path: 'local'}]) {
    expect(() => parseResource({...resource, audition: {...audition,...invalid}})).toThrow('resources.invalid');
  }
  expect(() => parseResource({...resourceFromDefinition(BASIC_SYNTH), audition})).toThrow('resources.invalid');
});
it("refreshes a shared instrument's cached audio when the catalogue demonstration changes", async () => {
  const resource = resourceFromDefinition(instrument());
  const renderer = vi.fn(async (p: ReturnType<typeof definitionProject>) => renderProject(p));
  const get = libraryAudioCache();
  const first = await get('shared', resource, renderer);
  const changed = {...resource, audition: {midi: 65, velocity: 81, articulation: 'sustain'}};
  const second = await get('shared', changed, renderer);
  expect(second).not.toBe(first);
  expect(await get('shared', structuredClone(changed), renderer)).toBe(second);
  expect(renderer).toHaveBeenCalledTimes(2);
});
it("allows the full tail of the actual seeded round-robin sample", () => {
  const d = instrument(), first = d.instrument.regions[0];
  first.playback = 'one-shot';
  d.assets.long = {...d.assets.wave,id:'long',channels:[encodeSamples(new Float32Array(32000).fill(.05))]};
  d.instrument.regions.push({...first,id:'alternate',assetId:'long',roundRobin:1});
  d.instrument.id='keys-0';
  const project = definitionProject(d,true);
  const layer = project.inputs[0], score=layer.player.score!;
  const region=selectRegion(score.instruments[0],score.notes[0],layer.player.noiseSeed,new Map());
  expect(region?.assetId).toBe('long');
  expect([project.duration,layer.sourceEnd,layer.duration,layer.player.duration]).toEqual([4,4,4,4]);
  expect(scoreIssues(score,project.assets,layer.duration,layer.player.noiseSeed)).toEqual([]);
  const audio=renderProject(project);
  expect(audio.left[3*audio.sampleRate]).toBeGreaterThan(0);
});
it("separates definitions from player values and carries both through portable native saves", () => {
  const definition = structuredClone(BASIC_SYNTH);
  const first = definitionProject(definition), second = definitionProject(definition);
  first.inputs[0].player.frequency = 880;
  definition.defaults.frequency = 440;
  expect(second.inputs[0].player.frequency).toBe(220);
  expect(first.inputs[0].player.synth!.defaults.frequency).toBe(220);
  const reopened = parseProject(projectDocument(first));
  expect(reopened.inputs[0].player.frequency).toBe(880);
  expect(reopened.inputs[0].player.synth!.algorithm).toBe("oscillator-v1");
  expect(renderProject(reopened, 8000).left).toEqual(renderProject(first, 8000).left);
});
it("keeps existing oscillator output when adding its explicit definition", () => {
  const p = definitionProject(BASIC_SYNTH);
  const expected = renderProject(p, 8000).left;
  delete p.inputs[0].player.synth;
  expect(renderProject(p, 8000).left).toEqual(expected);
});
it("saves definitions independently of projects and returns isolated validated copies", async () => {
  const d = structuredClone(BASIC_SYNTH); d.id = "custom";
  await saveDefinition(d);
  d.name = "changed";
  expect((await listDefinitions())[0].name).toBe(BASIC_SYNTH.name);
  const loaded = await loadDefinition("custom");
  expect(loaded).toEqual({ ...BASIC_SYNTH, id: "custom" });
  if (loaded.schema === "momo.synth/v1") loaded.defaults.frequency = 1200;
  expect(await loadDefinition("custom")).not.toEqual(loaded);
  await saveDefinition(instrument());
  expect((await loadDefinition("keys")).schema).toBe("momo.instrument/v1");
});
it("rejects unsupported algorithms, nonfinite parameters, dangling mappings and corrupt recordings", () => {
  expect(() => parseSynth({ ...BASIC_SYNTH, algorithm: "user-code" })).toThrow();
  expect(() => parseSynth({ ...BASIC_SYNTH, defaults: { ...BASIC_SYNTH.defaults, cutoff: Infinity } })).toThrow();
  const d = instrument(); d.instrument.regions[0].assetId = "missing";
  expect(() => parseDefinition(d)).toThrow();
  d.instrument.regions[0].assetId = "wave"; d.assets.wave.channels = ["bad"];
  expect(() => parseDefinition(d)).toThrow();
});
it("creates blank instrument players while preview notes remain temporary", () => {
  const d = instrument(), p = definitionProject(d), preview = definitionProject(d, true);
  expect(p.inputs[0].player.score!.notes).toEqual([]);
  expect(preview.inputs[0].player.score!.notes).toHaveLength(1);
  expect(renderProject(preview, 8000).peak).toBeGreaterThan(0);
  expect(parseDefinition(d)).not.toHaveProperty("notes");
});
it("switches an instrument without changing notes, read settings or effects, remapping audio IDs", () => {
  const p = definitionProject(instrument(), true), input = p.inputs[0];
  input.start = 1; input.sourceStart = 0.1; input.sourceEnd = 0.9;
  input.speed = 2; input.loop = true; input.duration = 1.5;
  input.player.effects = { ...DEFAULT_EFFECTS, delayWet: 0.3 };
  const next = instrument(); next.instrument.id = "other"; next.instrument.name = "Other";
  const result = bindDefinition(p, input.id, next), bound = result.inputs[0];
  expect({ ...bound, player: undefined }).toEqual({ ...input, player: undefined });
  expect(bound.player.effects).toEqual(input.player.effects);
  expect(bound.player.score!.notes[0]).toEqual({ ...input.player.score!.notes[0], instrumentId: "other" });
  const mapped = bound.player.score!.instruments[0].regions[0].assetId;
  expect(mapped).not.toBe("wave"); expect(result.assets[mapped].channels).toEqual(next.assets.wave.channels);
  expect(parseProject(projectDocument(result)).inputs[0].player.score).toEqual(bound.player.score);
  expect(p.inputs[0].player.score!.instruments[0].id).toBe("keys");
});
it("preserves uncovered notes for the editor to resolve after switching instruments", () => {
  const p = definitionProject(instrument(), true), input = p.inputs[0];
  input.player.score!.notes[0] = {
    ...input.player.score!.notes[0],
    midi: 90,
    articulation: "missing-style",
  };
  const next = instrument();
  next.instrument.id = "other";
  const bound = bindDefinition(p, input.id, next).inputs[0];
  const note = bound.player.score!.notes[0];
  expect(note.instrumentId).toBe("other");
  expect(note.midi).toBe(90);
  expect(note.articulation).toBe("missing-style");
  expect(note.start).toBe(input.player.score!.notes[0].start);
  expect(note.duration).toBe(input.player.score!.notes[0].duration);
});
it("binds synth defaults without replacing duration or read range and rejects a mismatched type", () => {
  const p = definitionProject(BASIC_SYNTH), input = p.inputs[0]; input.sourceStart = 0.1;
  const d = { ...structuredClone(BASIC_SYNTH), id: "custom" }; d.defaults.frequency = 880;
  const next = bindDefinition(p, input.id, d).inputs[0];
  expect(next.player.frequency).toBe(880); expect(next.player.duration).toBe(input.player.duration);
  expect(next.sourceStart).toBe(0.1); expect(next.duration).toBe(input.duration);
  expect(() => bindDefinition(p, input.id, instrument())).toThrow();
});
