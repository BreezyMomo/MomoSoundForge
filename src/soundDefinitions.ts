import { BASIC_SYNTH, parseSynth, playerSynthValues, synthValues, type SynthDefinition } from "./synthesizers";
import { compileAuthoredSynth } from "./supercollider/authoredSynth";
import { withScDefaults, withScSource } from "./supercollider/parameters";
import { emptyScore, noteEndSeconds, selectRegion, remapInstrumentAssets, type Instrument, type NoteEvent } from "./instruments";
import type { InstrumentAudition } from './instrumentAudition';
import { getInstrumentPads, isDrumPerformance } from "./instrumentPads";
import { getChordAction } from "./instrumentActions";
import { makeLayer, makeProject, parseProject, projectForSave, uid, type Project, type SampleAsset } from "./model";
export type InstrumentDefinition = {
  schema: "momo.instrument/v1";
  instrument: Instrument;
  assets: Record<string, SampleAsset>;
};
export type SoundDefinition = SynthDefinition | InstrumentDefinition;
export const definitionId = (d: SoundDefinition) => d.schema === "momo.synth/v1" ? d.id : d.instrument.id;
export const definitionName = (d: SoundDefinition) => d.schema === "momo.synth/v1" ? d.name : d.instrument.name;
/** A synth can voice a note track without creating a separate library resource. */
export function noteTrackDefinition(raw: SoundDefinition): InstrumentDefinition {
  const d = parseDefinition(raw);
  if (d.schema === 'momo.instrument/v1') return d;
  return { schema: 'momo.instrument/v1', assets: {}, instrument: {
    id: uid(), name: d.name, keyRange: { low: 0, high: 127 }, regions: [{
      id: uid(), assetId: '', synth: d, synthValues: synthValues(d), rootMidi: 60,
      keyLow: 0, keyHigh: 127, velocityLow: 1, velocityHigh: 127,
      articulation: 'normal', roundRobin: 0, tuneCents: 0, gainDb: 0, releaseSeconds: 0.12,
    }],
  } };
}
export function parseDefinition(raw: unknown): SoundDefinition {
  const d = raw as SoundDefinition;
  if (d?.schema === "momo.synth/v1") return parseSynth(d);
  if (d?.schema !== "momo.instrument/v1" || !d.instrument || !d.assets) throw Error("definition.invalid");
  const p = parseProject({ ...makeProject(d.instrument.name), assets: d.assets,
    inputs: [makeLayer({ type: "instrument", score: { ...emptyScore(), instruments: [d.instrument] } })] });
  return { schema: "momo.instrument/v1", instrument: p.inputs[0].player.score!.instruments[0], assets: projectForSave(p).assets };
}
/** Carry the reviewed action into a new score even if an older library kept it in the catalog. */
function instrumentForScore(source: Instrument): Instrument {
  const instrument = structuredClone(source);
  if (!instrument.performance) {
    const action = getChordAction(instrument);
    if (action) instrument.performance = {kind: "pitch", settings: { chordAction: action }};
  }
  return instrument;
}

export function definitionProject(raw: SoundDefinition, preview = false, audition?: InstrumentAudition): Project {
  const d = parseDefinition(raw), p = makeProject(definitionName(d));
  p.master = 1; p.duration = d.schema === "momo.synth/v1" ? 0.5 : preview ? 2 : 4;
  if (d.schema === "momo.synth/v1") {
    if (d.scProgram?.voice==="authored-v1") {
      const {life}=compileAuthoredSynth(d.scProgram.source).defaults;
      p.duration=Math.min(30,Math.max(0.1,life??1));
    }
    p.inputs = [makeLayer({ name: d.name, synth: d, ...d.defaults, ...(d.initialGain !== undefined && {gain:d.initialGain}), duration: p.duration })];
  } else {
    const instrument = instrumentForScore(d.instrument), score = { ...emptyScore(), instruments: [instrument] };
    const layer = makeLayer({ name: instrument.name, type: "instrument", score, duration: p.duration,
      gain: 1, attack: 0, release: 0, decay: 0, cutoff: 22000 });
    if (preview) {
      const r = instrument.regions.find(r => d.assets[r.assetId]?.reference && r.keyLow <= 60 && r.keyHigh >= 60 && r.velocityLow <= 90 && r.velocityHigh >= 90) ?? instrument.regions[0];
      const base = { id: 'definition-audition', instrumentId: instrument.id, start: 0, duration: 1 };
      const demo = audition && { ...base, midi: audition.midi, velocity: audition.velocity, articulation: audition.articulation,
        ...(audition.slide && !isDrumPerformance(instrument) ? { expression: { slide: audition.slide } } : {}) };
      const choose = (note: NoteEvent) => selectRegion(instrument, note, layer.player.noiseSeed, new Map());
      // A catalogue hint can become stale after editing a local copy of the mapping.
      const note = demo && choose(demo) ? demo : { ...base, midi: Math.max(r.keyLow, Math.min(r.keyHigh, r.rootMidi)),
        velocity: Math.round((r.velocityLow + r.velocityHigh) / 2), articulation: r.articulation };
      layer.player.score!.notes = [note];
      p.duration = Math.max(p.duration, noteEndSeconds(note, choose(note), d.assets, score.bpm));
      layer.duration = layer.sourceEnd = layer.player.duration = p.duration;
    }
    p.assets = structuredClone(d.assets);
    p.inputs = [layer];
  }
  return p;
}
/** Match the drum that was played even when the destination kit assigns it to another note. */
export function remapDrumNotes(notes: NoteEvent[], previous: Instrument, next: Instrument): NoteEvent[] {
  if (!isDrumPerformance(previous) || !isDrumPerformance(next)) return notes;
  const idsByMidi = new Map(getInstrumentPads(previous).map(pad => [pad.midi, pad.id]));
  const keysById = new Map(getInstrumentPads(next).map(pad => [pad.id, pad.midi]));
  const assigned = new Set(next.regions.map(region => region.keyLow));
  return notes.map(note => {
    if (note.instrumentId !== previous.id) return note;
    const id = idsByMidi.get(note.midi);
    const midi = id !== undefined ? keysById.get(id) : undefined;
    if (midi === undefined || !assigned.has(midi)) throw Error('definition.missingDrumPiece');
    return midi === note.midi ? note : { ...note, midi };
  });
}
/** Definitions are immutable snapshots in players; replacing one never edits library records. */
export function bindDefinition(project: Project, id: string, raw: SoundDefinition, voiceId?:string): Project {
  const d = parseDefinition(raw), target = project.inputs.find(l => l.id === id);
  if (!target || target.player.type !== (d.schema === "momo.synth/v1" ? "synth" : "instrument")) throw Error("definition.typeMismatch");
  let assets = project.assets;
  const input = structuredClone(target);
  if (d.schema === "momo.synth/v1") {
    input.player = { ...input.player, ...d.defaults, synth: d, synthValues: synthValues(d) };
    // Parameter bindings belong to the old algorithm's parameter meanings.
    if (target.player.synth?.algorithm !== d.algorithm) {
      if (input.automation) { input.automation = {...input.automation}; delete input.automation.cutoff; }
      project = {...project, controls:project.controls?.map(c=>({...c,mappings:c.mappings.filter(b=>b.layerId !== id || ['start','gain','pan'].includes(b.parameter))}))};
    }
  } else {
    const mapping = new Map(Object.keys(d.assets).map(k => [k, uid()]));
    assets = { ...assets, ...Object.fromEntries(Object.values(d.assets).map(a => {
      const id = mapping.get(a.id)!; return [id, { ...a, id }];
    })) };
    const instrument = instrumentForScore(d.instrument);
    remapInstrumentAssets(instrument, id => mapping.get(id)!);
    const score=input.player.score??emptyScore();
    if(voiceId&&!score.instruments.some(i=>i.id===voiceId))throw Error('error.scopeChanged');
    if(voiceId&&score.instruments.some(i=>i.id!==voiceId&&i.id===instrument.id))instrument.id=uid();
    let notes = score.notes;
    for (const previous of score.instruments)
      if (!voiceId || previous.id === voiceId) notes = remapDrumNotes(notes, previous, instrument);
    input.player.score = {...score,
      instruments:voiceId?score.instruments.map(i=>i.id===voiceId?instrument:i):[instrument],
      notes:notes.map(n=>(!voiceId||n.instrumentId===voiceId)?{...n,instrumentId:instrument.id}:n)};

  }
  // All parent read settings, notes, own effects and the player body duration survive selection.
  return parseProject(projectForSave({ ...project, assets, inputs: project.inputs.map(l => l.id === id ? input : l) }));
}
export function synthFromPlayer(project: Project, id: string): SynthDefinition {
  const p = project.inputs.find(l => l.id === id)?.player;
  if (p?.type !== "synth") throw Error("definition.typeMismatch");
  const sc = p.synth?.scProgram;
  const authored = sc?.voice === 'authored-v1' ? withScSource(sc,withScDefaults(sc.source,{...playerSynthValues(p), freq:p.frequency, life:p.duration})) : undefined;
  return parseSynth({ ...(p.synth ?? BASIC_SYNTH), ...(authored ? {scProgram:authored} : {}), ...(p.synth?.program?{program:{...p.synth.program,parameters:p.synth.program.parameters.map(x=>({...x,default:p.synthValues?.[x.variable]??x.default}))}}:{}), defaults: { wave: p.wave, frequency: p.frequency,
    endFrequency: p.endFrequency, attack: p.attack, release: p.release, decay: p.decay, cutoff: p.cutoff, drive: p.drive } });
}
