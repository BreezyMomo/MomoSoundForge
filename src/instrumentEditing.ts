import { uid } from './model';
import { parseDefinition, type InstrumentDefinition } from './soundDefinitions';
import { sameRegionGroup, type SampleRegion } from './instruments';
import { bindInstrumentNote, playableNoteMappings, type NoteSource } from './instrumentMapping';
import { synthValues } from './synthesizers';
import { compileAuthoredSynth } from './supercollider/authoredSynth';
import { withScDefaults, withScSource } from './supercollider/parameters';
import type { AuthoredProgram } from './supercollider/program';

export const PIANO_KEY_RANGE = { low: 21, high: 108 } as const;

export function instrumentRange(d: InstrumentDefinition) {
  return d.instrument.keyRange ?? (d.instrument.regions.length
    ? { low: Math.min(...d.instrument.regions.map(r => r.keyLow)), high: Math.max(...d.instrument.regions.map(r => r.keyHigh)) }
    : { low: 60, high: 72 });
}

function checkRange(low: number, high: number) {
  if (!Number.isInteger(low) || !Number.isInteger(high) || low < 0 || high > 127 || high < low) throw Error('instrument.invalidRange');
}

export function setInstrumentRange(d: InstrumentDefinition, low: number, high: number): InstrumentDefinition {
  checkRange(low, high);
  const current = instrumentRange(d);
  if (low === current.low && high === current.high) return d;
  const regions = d.instrument.regions;
  const voice = sharedInstrumentVoice(d);
  // A shared voice covering the whole keyboard follows both endpoints. Gaps and
  // layered mappings are intentional and must survive a range edit.
  if (voice && regions.reduce((n,r) => n + r.keyHigh - r.keyLow + 1, 0) === current.high - current.low + 1) {
    return {...d, instrument:{...d.instrument, keyRange:{low,high}, regions:[{...voice,keyLow:low,keyHigh:high}]}};
  }
  if (regions.some(r => r.keyLow < low || r.keyHigh > high)) throw Error('instrument.rangeHasSources');
  return { ...d, instrument: { ...d.instrument, keyRange: { low, high } } };
}

/** Localize the audible settings before editing one note. Shared neighboring keys stay intact. */
function localize(d: InstrumentDefinition, midi: number) {
  const source = playableNoteMappings(d, midi), groups: { original: SampleRegion; id: string }[] = [];
  checkOverlaps(source);
  const copies = source.map(r => {
    let group = groups.find(g => g.original.articulation === r.articulation && sameRegionGroup(g.original, r));
    if (!group) { group = { original: r, id: uid() }; groups.push(group); }
    return { ...r, id: r.keyLow === midi && r.keyHigh === midi ? r.id : uid(), keyLow: midi, keyHigh: midi, playbackGroup: group.id };
  });
  return { source, copies, definition: { ...d, instrument: { ...d.instrument,
    regions: [...d.instrument.regions.filter(r => r.keyLow !== midi || r.keyHigh !== midi), ...copies] } } };
}

function clean(d: InstrumentDefinition) { return parseDefinition(structuredClone(d)) as InstrumentDefinition; }

// A pitch-only edit may regroup identical, non-overlapping mappings. Leave authored
// velocity layers, alternates and pitch-specific tuning to the detailed editor.
export function sharedInstrumentVoice(d:InstrumentDefinition):SampleRegion|undefined {
  const ordered=[...d.instrument.regions].sort((a,b)=>a.keyLow-b.keyLow);
  if (!ordered.length) return;
  const signature=({id,keyLow,keyHigh,...sound}:SampleRegion)=>JSON.stringify(sound);
  const first=signature(ordered[0]);
  if (ordered.some((r,i)=>(i>0&&ordered[i-1].keyHigh>=r.keyLow)||signature(r)!==first)) return;
  return ordered[0];
}

/** The editor shows the values this instrument actually plays, including saved track overrides. */
export function instrumentCodeProgram(voice:SampleRegion | undefined):AuthoredProgram | undefined {
  const program = voice?.synth?.scProgram;
  if (program?.voice !== 'authored-v1') return;
  if (!voice?.synthValues || !Object.keys(voice.synthValues).length) return program;
  const source = withScDefaults(program.source, voice.synthValues);
  return source === program.source ? program : withScSource(program, source);
}

/** Incomplete text stays in the undoable draft. Only a compiled draft may be played or saved. */
export function editInstrumentCode(d:InstrumentDefinition, program:AuthoredProgram, previous:AuthoredProgram | undefined, importedName?:string):InstrumentDefinition {
  const voice = sharedInstrumentVoice(d);
  const synth = voice?.synth;
  if (!synth || synth.scProgram?.voice !== 'authored-v1') throw Error('instrument.separateTimbres');
  let compiled;
  try { compiled = compileAuthoredSynth(program.source); } catch { /* The editor reports the syntax error. */ }
  let playback = voice.playback;
  let updated = {...synth, scProgram:program};
  if (compiled) {
    const gated = Object.hasOwn(compiled.defaults, 'gate');
    const before = previous && compileAuthoredSynth(previous.source);
    if (!before || Object.hasOwn(before.defaults, 'gate') !== gated || importedName) playback = gated ? 'gate' : 'one-shot';
    const pitch = Math.min(20000, Math.max(20, compiled.defaults.freq ?? 440));
    const name = importedName || (before?.name === compiled.name ? synth.name : compiled.name);
    updated = {...updated, name, scProgram:withScSource(program, program.source),
      defaults:{...synth.defaults, frequency:pitch, endFrequency:pitch}};
  }
  return {...d, instrument:{...d.instrument, regions:d.instrument.regions.map(region=>({
    ...region, synth:updated, synthValues:undefined, playback,
  }))}};
}

/** A shared timbre can span disjoint playable ranges. Keep their mappings and IDs. */
export function setInstrumentTimbre(d:InstrumentDefinition, variable:string, value:number):InstrumentDefinition {
  const voice=sharedInstrumentVoice(d);
  if(!voice?.synth)throw Error('instrument.separateTimbres');
  const values=synthValues(voice.synth,{...voice.synthValues,[variable]:value});
  return {...d,instrument:{...d.instrument,regions:d.instrument.regions.map(r=>({...r,synthValues:{...values}}))}};
}

export function setPlayableKeys(d:InstrumentDefinition,keys:number[]):InstrumentDefinition {
  const voice=sharedInstrumentVoice(d), range=instrumentRange(d);
  if(!voice||!keys.length)throw Error('instrument.invalidRange');
  const runs:SampleRegion[]=[];
  for(const midi of [...new Set(keys)].sort((a,b)=>a-b)){
    if(!Number.isInteger(midi)||midi<range.low||midi>range.high)throw Error('instrument.invalidRange');
    const last=runs.at(-1);
    if(last&&last.keyHigh===midi-1)last.keyHigh=midi;
    else runs.push({...voice,id:d.instrument.regions.find(r=>r.keyLow===midi)?.id??uid(),keyLow:midi,keyHigh:midi});
  }
  return clean({...d,instrument:{...d.instrument,regions:runs}});
}

export function missingVelocities(regions: SampleRegion[], articulation: string) {
  const styled = regions.filter(r => r.articulation === articulation);
  const gaps: { low: number; high: number }[] = [];
  for (let velocity = 1; velocity <= 127; velocity++) {
    if (styled.some(r => velocity >= r.velocityLow && velocity <= r.velocityHigh)) continue;
    const last = gaps.at(-1);
    if (last && last.high === velocity - 1) last.high = velocity;
    else gaps.push({ low: velocity, high: velocity });
  }
  return gaps.map(g => g.low === g.high ? `${g.low}` : `${g.low}–${g.high}`).join(', ');
}

// Ambiguous imported mappings need explicit editing, not a copy whose priority changes with pitch.
function checkOverlaps(regions: SampleRegion[]) {
  for (let i = 0; i < regions.length; i++) for (let j = i + 1; j < regions.length; j++) {
    const a = regions[i], b = regions[j];
    if (a.articulation === b.articulation && Math.max(a.velocityLow, b.velocityLow) <= Math.min(a.velocityHigh, b.velocityHigh)
      && !sameRegionGroup(a, b)) throw Error('instrument.overlappingSettings');
  }
}

export type InstrumentVariant = { type: 'take' } | { type: 'strength'; split: number } | { type: 'style'; name: string };

/** Add a source atomically: cancelling the picker never leaves a half-created velocity split. */
export function addInstrumentVariant(d: InstrumentDefinition, midi: number, settingId: string, action: InstrumentVariant, source: NoteSource) {
  const local = localize(d, midi), index = local.source.findIndex(r => r.id === settingId);
  if (index < 0) throw Error('error.scopeChanged');
  const selected = local.copies[index];
  let added: SampleRegion;
  if (action.type === 'style') {
    const name = action.name.trim();
    if (!name || name.length > 60) throw Error('instrument.styleRequired');
    if (local.source.some(r => r.articulation === name)) throw Error('instrument.styleExists');
    added = { ...selected, id: uid(), articulation: name, velocityLow: 1, velocityHigh: 127, roundRobin: 0, playbackGroup: uid() };
  } else {
    const peers = local.copies.filter(r => r.articulation === selected.articulation && sameRegionGroup(r, selected));
    if (action.type === 'take') {
      if (Math.max(...peers.map(r => r.roundRobin)) >= 127) throw Error('instrument.tooManyTakes');
      added = { ...selected, id: uid(), roundRobin: Math.max(...peers.map(r => r.roundRobin)) + 1 };
    } else {
      if (!Number.isInteger(action.split) || action.split < selected.velocityLow || action.split >= selected.velocityHigh) throw Error('instrument.invalidSplit');
      const high = selected.velocityHigh;
      for (const r of peers) r.velocityHigh = action.split;
      added = { ...selected, id: uid(), velocityLow: action.split + 1, velocityHigh: high, roundRobin: 0, playbackGroup: uid() };
    }
  }
  local.definition.instrument.regions.push(added);
  return bindInstrumentNote(local.definition, midi, source, added.id);
}

export function setNotePlayback(d: InstrumentDefinition, midi: number, settingId: string, playback: 'gate' | 'one-shot') {
  const local = localize(d, midi), index = local.source.findIndex(r => r.id === settingId);
  if (index < 0) throw Error('error.scopeChanged');
  local.copies[index].playback = playback;
  return clean(local.definition);
}

/** Copy the note's full performance set into empty keys only, compacting contiguous runs. */
export function fillInstrumentRange(d: InstrumentDefinition, midi: number, low: number, high: number) {
  checkRange(low, high);
  const range = instrumentRange(d);
  if (low < range.low || high > range.high) throw Error('instrument.invalidRange');
  const templates = playableNoteMappings(d, midi);
  if (!templates.length) throw Error('resources.unmapped');
  checkOverlaps(templates);
  const runs: { low: number; high: number }[] = [];
  for (let key = low; key <= high; key++) {
    if (playableNoteMappings(d, key).length) continue;
    const last = runs.at(-1);
    if (last && last.high === key - 1) last.high = key;
    else runs.push({ low: key, high: key });
  }
  if (!runs.length) throw Error('instrument.noEmptyNotes');
  const copies = runs.flatMap(run => {
    const groups: { original: SampleRegion; id: string }[] = [];
    return templates.map(r => {
      let group = groups.find(g => g.original.articulation === r.articulation && sameRegionGroup(g.original, r));
      if (!group) { group = { original: r, id: uid() }; groups.push(group); }
      return { ...r, id: uid(), keyLow: run.low, keyHigh: run.high, playbackGroup: group.id };
    });
  });
  return clean({ ...d, instrument: { ...d.instrument, regions: [...d.instrument.regions, ...copies] } });
}
