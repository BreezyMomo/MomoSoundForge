import { mixScNotes, type ScNote } from "./supercollider/performance";
import { assembleSoundFont, validateSoundFontPreset, type SoundFontPreset } from "./soundFontPreset";
import { renderSoundFont, SOUND_FONT_RATE, type SoundFontNote } from "./soundfont/runtime";
import { compileAuthoredSynth } from "./supercollider/authoredSynth";
import { gestureReader, validSampleGesture, type SampleGesture } from "./sampleGesture";
import type { SampleAsset } from "./model";
import { decodeSamples, stableHash, rng } from "./model";
import { parseSynth, synthValues, expressionVoice, synthSample, type SynthDefinition } from './synthesizers';
import { compileExpression } from './synthExpression';
import { sampleFrames, embeddedFrames } from './sampleReference';
import { validateArticulationNames, type ArticulationNames } from './articulationNames';
import { activeExpression, expressionPlan, isNoteExpression, type NoteExpression } from "./noteExpression";
export const MAX_SCORE_NOTES = 256;
export const MAX_TOTAL_NOTES = 1024;
export const MAX_NOTE_EVENT_FILE_BYTES = 4 * 1024 * 1024;
export type SampleRegion = {
  id: string;
  assetId: string;
  soundFont?: true;
  synth?: SynthDefinition;
  synthValues?: Record<string, number>;
  rootMidi: number;
  fixedPitch?: boolean;
  /** One-shot recordings ignore note-off; sustain loops and release samples are bypassed. */
  playback?: 'gate' | 'one-shot';
  keyLow: number;
  keyHigh: number;
  velocityLow: number;
  velocityHigh: number;
  articulation: string;
  roundRobin: number;
  /** Explicit alternating group for per-note overrides with different recording pitches. */
  playbackGroup?: string;
  tuneCents: number;
  gainDb: number;
  releaseSeconds: number;
  releaseAssetId?: string;
  /** Authored sample playback, independent of the parent layer's mix envelope. */
  sampleOffset?: number;
  gesture?: SampleGesture;
  envelope?: { attack: number; decay: number; sustain: number };
  releaseVoice?: { rootMidi: number; tuneCents: number; gainDb: number; offset: number; decayDbPerSecond: number };
  loop?: { start: number; end: number; crossfade: number; verified: true };
};
export type InstrumentPad = {
  id: string;
  midi: number;
  name: string;
  names?: { zh: string; en: string };
};
export type PerformanceSetting = string | number | boolean | null | PerformanceSetting[] | { [key: string]: PerformanceSetting };
export type InstrumentPerformance = {
  /** An unrecognized playing surface can still use the instrument's ordinary note regions. */
  kind: string;
  pads?: InstrumentPad[];
  settings?: Record<string, PerformanceSetting>;
};
export type Instrument = {
  id: string;
  name: string;
  soundFont?: SoundFontPreset;
  source?: string;
  license?: string;
  /** Localized display labels; excluded from immutable sound identity. */
  articulationNames?: ArticulationNames;
  /** Omitted for instruments played by pitch. Pads use the same MIDI events and render path. */
  performance?: InstrumentPerformance;
  /** Intended keyboard range; unassigned notes inside it remain silent. */
  keyRange?: { low: number; high: number };
  regions: SampleRegion[];
};
export type NoteEvent = {
  id: string;
  instrumentId: string;
  midi: number;
  start: number;
  duration: number;
  velocity: number;
  articulation: string;
  expression?: NoteExpression;
  /** Performed values for this action, separate from the instrument's playing-surface settings. */
  performanceData?: Record<string, PerformanceSetting>;
};
export type Score = {
  schema: "momo.score/v1";
  bpm: number;
  instruments: Instrument[];
  notes: NoteEvent[];
};
export const beatsToSeconds = (beat: number, bpm: number) => (beat * 60) / bpm;
export const secondsToBeats = (seconds: number, bpm: number) =>
  (seconds * bpm) / 60;
export const emptyScore = (): Score => ({
  schema: "momo.score/v1",
  bpm: 120,
  instruments: [],
  notes: [],
});
const number = (v: unknown, low: number, high: number) =>
  typeof v === "number" && Number.isFinite(v) && v >= low && v <= high;
const integer = (v: unknown, low: number, high: number) =>
  number(v, low, high) && Number.isInteger(v);
const text = (v: unknown, max = 120) =>
  typeof v === "string" && v.length > 0 && v.length <= max;
const instrumentDataLimits = { nodes: 1024, depth: 8, bytes: 16 * 1024 };
const eventDataLimits = { nodes: 128, depth: 6, bytes: 2 * 1024 };
function validatePerformanceObject(settings: unknown, limits: typeof instrumentDataLimits) {
  let count = 0;
  function check(value: unknown, depth: number) {
    if (++count > limits.nodes || depth > limits.depth) throw Error('score.invalid');
    if (value === null || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return;
    if (typeof value === 'string' && value.length <= 512) return;
    if (Array.isArray(value) && value.length <= 128) {
      for (const item of value) check(item, depth + 1);
      return;
    }
    if (!value || typeof value !== 'object' || ![null, Object.prototype].includes(Object.getPrototypeOf(value))) throw Error('score.invalid');
    const keys = Object.keys(value);
    if (keys.length > 64) throw Error('score.invalid');
    for (const key of keys) {
      if (!key.trim() || key.length > 64 || ['__proto__', 'prototype', 'constructor'].includes(key)) throw Error('score.invalid');
      check((value as Record<string, unknown>)[key], depth + 1);
    }
  }
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw Error('score.invalid');
  check(settings, 0);
  if (new TextEncoder().encode(JSON.stringify(settings)).length > limits.bytes) throw Error('score.invalid');
}
function validatePerformance(performance: InstrumentPerformance, regions: SampleRegion[]) {
  if (!performance || typeof performance !== 'object' || Array.isArray(performance)
    || !text(performance.kind, 60) || !performance.kind.trim()
    || Object.keys(performance).some(key => !['kind', 'pads', 'settings'].includes(key))) throw Error('score.invalid');
  if (performance.settings !== undefined) validatePerformanceObject(performance.settings, instrumentDataLimits);
  const { pads } = performance;
  if (pads === undefined && performance.kind !== 'drums') return;
  if (!Array.isArray(pads) || pads.length > 128 || (performance.kind === 'drums' && !pads.length)) throw Error('score.invalid');
  const padIds = new Set<string>(), keys = new Set<number>();
  for (const pad of pads) {
    if (!pad || typeof pad !== 'object' || Array.isArray(pad)
      || Object.keys(pad).some(key => !['id', 'midi', 'name', 'names'].includes(key))
      || !text(pad.id, 60) || !pad.id.trim() || ['__proto__','constructor','prototype'].includes(pad.id)
      || !text(pad.name) || !pad.name.trim() || !integer(pad.midi, 0, 127)
      || padIds.has(pad.id) || keys.has(pad.midi)) throw Error('score.invalid');
    if (pad.names !== undefined) validateArticulationNames({ [pad.id]: pad.names });
    keys.add(pad.midi);
    padIds.add(pad.id);
  }
  // A pad can be waiting for a source. Every mapped key in a drum kit must still be reachable.
  if (performance.kind === 'drums') {
    for (const region of regions)
      if (region.keyLow !== region.keyHigh || !keys.has(region.keyLow)) throw Error('score.invalid');
  }
}
export function validateScore(
  score: Score,
  assets: Record<string, SampleAsset>,
) {
  const fail = (): never => {
    throw Error("score.invalid");
  };
  if (
    !score ||
    score.schema !== "momo.score/v1" ||
    !number(score.bpm, 20, 300) ||
    !Array.isArray(score.instruments) ||
    score.instruments.length > 8 ||
    !Array.isArray(score.notes) ||
    score.notes.length > MAX_SCORE_NOTES
  )
    fail();
  const ids = new Set<string>();
  let regions = 0;
  for (const inst of score.instruments) {
    if (
      !inst ||
      !text(inst.id) ||
      ids.has(inst.id) ||
      !text(inst.name) ||
      !Array.isArray(inst.regions) ||
      !inst.regions.length ||
      (inst.source !== undefined && !text(inst.source, 1000)) ||
      (inst.license !== undefined && !text(inst.license, 1000))
    )
      fail();
    ids.add(inst.id);
    if(inst.soundFont!==undefined) validateSoundFontPreset(inst.soundFont,assets);
    if (inst.articulationNames !== undefined) validateArticulationNames(inst.articulationNames);
    if (inst.keyRange !== undefined && (!inst.keyRange || !integer(inst.keyRange.low, 0, 127) || !integer(inst.keyRange.high, inst.keyRange.low, 127))) fail();
    const regionIds = new Set<string>();
    for (const r of inst.regions) {
      if (
        ++regions > 512 ||
        !r ||
        !text(r.id) ||
        regionIds.has(r.id) ||
        (r.soundFont !== undefined && (r.soundFont !== true || !inst.soundFont || r.synth)) ||
        (!r.synth && (!text(r.assetId) || !Object.hasOwn(assets, r.assetId))) ||
        !integer(r.rootMidi, 0, 127) ||
        (r.fixedPitch !== undefined && typeof r.fixedPitch !== 'boolean') ||
        (r.playback !== undefined && r.playback !== 'gate' && r.playback !== 'one-shot') ||
        !integer(r.keyLow, 0, 127) ||
        !integer(r.keyHigh, r.keyLow, 127) ||
        !integer(r.velocityLow, 1, 127) ||
        !integer(r.velocityHigh, r.velocityLow, 127) ||
        !text(r.articulation, 60) ||
        !integer(r.roundRobin, 0, 127) ||
        (r.playbackGroup!==undefined&&!text(r.playbackGroup)) ||
        !number(r.tuneCents, -1200, 1200) ||
        !number(r.gainDb, -60, 24) ||
        !number(r.releaseSeconds, 0.005, 30)
      )
        fail();
      regionIds.add(r.id);
      if (r.gesture !== undefined && (r.synth || !assets[r.assetId] ||
          !validSampleGesture(r.gesture, sampleFrames(assets[r.assetId]), assets[r.assetId].sampleRate))) fail();
      if (r.sampleOffset !== undefined && (r.synth || !assets[r.assetId] || !integer(r.sampleOffset, 0, (r.gesture?.frames ?? sampleFrames(assets[r.assetId])) - 1))) fail();
      if (r.envelope !== undefined && (!r.envelope || !number(r.envelope.attack, 0, 30) || !number(r.envelope.decay, 0, 100) || !number(r.envelope.sustain, 0, 1) || r.synth)) fail();
      if (r.releaseVoice !== undefined && (!r.releaseVoice || !r.releaseAssetId || !assets[r.releaseAssetId] || !integer(r.releaseVoice.rootMidi, 0, 127)
        || !number(r.releaseVoice.tuneCents, -1200, 1200) || !number(r.releaseVoice.gainDb, -60, 24)
        || !integer(r.releaseVoice.offset, 0, sampleFrames(assets[r.releaseAssetId]) - 1)
        || !number(r.releaseVoice.decayDbPerSecond, 0, 200) || r.synth)) fail();
      if (inst.keyRange && (r.keyLow < inst.keyRange.low || r.keyHigh > inst.keyRange.high)) fail();
      if (r.synth) {
        r.synth = parseSynth(r.synth); r.synthValues = synthValues(r.synth,r.synthValues);
        if (r.assetId !== '' || r.loop || r.releaseAssetId) fail();
      }
      if (
        r.releaseAssetId !== undefined &&
        (!text(r.releaseAssetId) || !Object.hasOwn(assets, r.releaseAssetId))
      )
        fail();
      if (r.loop) {
        const frames = r.gesture?.frames ?? sampleFrames(assets[r.assetId]),
          loop = r.loop;
        if (
          loop.verified !== true ||
          !integer(loop.start, 0, frames - 33) ||
          !integer(loop.end, loop.start + 32, frames) ||
          !integer(loop.crossfade, 16, Math.floor((loop.end - loop.start) / 2))
        )
          fail();
      }
    }
    if (inst.performance !== undefined) validatePerformance(inst.performance, inst.regions);
  }
  const noteIds = new Set<string>();
  for (const n of score.notes) {
    if (
      !n ||
      !text(n.id) ||
      noteIds.has(n.id) ||
      !text(n.instrumentId) ||
      !integer(n.midi, 0, 127) ||
      !integer(n.velocity, 1, 127) ||
      !number(n.start, 0, Number.MAX_VALUE) ||
      !number(n.duration, 0.005, Number.MAX_VALUE) ||
      !text(n.articulation, 60) ||
      (n.expression !== undefined && !isNoteExpression(n.expression)) ||
      !Number.isFinite(beatsToSeconds(n.start + n.duration, score.bpm))
    )
      fail();
    // Unknown instruments remain editable and explicitly silent, rather than silently substituted.
    if (n.performanceData !== undefined) validatePerformanceObject(n.performanceData, eventDataLimits);
    noteIds.add(n.id);
  }
}
export function scoreAssets(score: Score): string[] {
  return score.instruments.flatMap(instrumentAssets);
}
export function instrumentAssets(instrument: Instrument): string[] {
  return [...(instrument.soundFont?.sampleAssets ?? []), ...instrument.regions.flatMap(r =>
    r.synth ? [] : r.releaseAssetId ? [r.assetId, r.releaseAssetId] : [r.assetId])];
}
export function remapInstrumentAssets(instrument: Instrument, replacement: (id: string) => string) {
  if(instrument.soundFont) instrument.soundFont.sampleAssets=instrument.soundFont.sampleAssets.map(replacement);
  for(const region of instrument.regions){
    if(!region.synth) region.assetId=replacement(region.assetId);
    if(region.releaseAssetId) region.releaseAssetId=replacement(region.releaseAssetId);
  }
}
export function orderedNotes(score: Score) {
  return [...score.notes].sort(
    (a, b) => a.start - b.start || a.id.localeCompare(b.id, "en"),
  );
}
/** Use the same ordering and round robin choices as playback when displaying a score. */
export function scoreRegions(score: Score, seed: number) {
  const counters = new Map<string, number>();
  const choices = new Map<string, SampleRegion | undefined>();
  for (const note of orderedNotes(score)) {
    const instrument = score.instruments.find(i => i.id === note.instrumentId);
    choices.set(note.id, selectRegion(instrument, note, seed, counters));
  }
  return choices;
}

export function notePerformance(note: NoteEvent, region: SampleRegion | undefined, bpm: number) {
  if (!region || region.fixedPitch || region.playback === "one-shot") return;
  const e = activeExpression(note.expression);
  if (!e) return;
  const plan = expressionPlan(e, beatsToSeconds(note.duration, bpm));
  if (!Number.isFinite(plan.sourceHeld)) throw Error("error.renderBudget");
  return plan;
}

export function expressionWork(
  plan: ReturnType<typeof expressionPlan>, frames: number, sampleRate: number,
  font: SoundFontPreset | undefined, assets: Record<string, SampleAsset>,
) {
  const sourceFrames = Math.ceil(plan.sourceAt(frames / sampleRate) * sampleRate) + 2;
  const operations = frames * 5 + sourceFrames * 2 +
    (font ? 65536 + font.sampleAssets.reduce((sum, id) => sum + sampleFrames(assets[id]), 0) / 4 : 0);
  return { sourceFrames, operations };
}

/** Per-frame sample cost for the renderer and AI preflight. Reusing one
 * recording many times is cheap to store, but each active voice still mixes. */
export function sampleVoiceCost(region: SampleRegion, sampleRate: number, channels: number) {
  const gesture = region.gesture;
  if (!gesture) return 2;
  const resampling = sampleRate === gesture.sampleRate ? 1 :
    2 * Math.ceil(10 * Math.max(1, sampleRate / gesture.sampleRate)) + 1;
  return channels * (resampling + 4);
}

/** Source prefixes needed by this exact deterministic performance, not the entire keyboard. */
export function requiredScoreAssets(score: Score, assets: Record<string, SampleAsset>, seed: number) {
  const required = new Map<string, number>(), counters = new Map<string, number>();
  const preparedPresets = new Set<SoundFontPreset>();
  const add = (id: string, frames: number) => {
    if (assets[id]) required.set(id, Math.max(required.get(id) ?? 0, Math.min(sampleFrames(assets[id]), Math.ceil(frames) + 2)));
  };
  for (const note of orderedNotes(score)) {
    const instrument=score.instruments.find(i => i.id === note.instrumentId);
    const r = selectRegion(instrument, note, seed, counters);
    if(r?.soundFont && instrument?.soundFont){
      if(!preparedPresets.has(instrument.soundFont)){
        for(const id of instrument.soundFont.sampleAssets) add(id,sampleFrames(assets[id]));
        preparedPresets.add(instrument.soundFont);
      }
      continue;
    }
    if (!r || r.synth || !assets[r.assetId]) continue;
    const a = assets[r.assetId], held = notePerformance(note, r, score.bpm)?.sourceHeld ?? beatsToSeconds(note.duration, score.bpm);
    const rate = 2 ** (((r.fixedPitch ? 0 : note.midi - r.rootMidi) + r.tuneCents / 100) / 12);
    add(r.assetId, r.gesture || r.playback === 'one-shot' ? sampleFrames(a) : r.loop ? r.loop.end : (r.sampleOffset ?? 0) + (held + r.releaseSeconds) * a.sampleRate * rate);
    if (r.playback !== 'one-shot' && r.releaseAssetId && assets[r.releaseAssetId]) add(r.releaseAssetId, r.releaseVoice
      ? sampleFrames(assets[r.releaseAssetId]) : r.releaseSeconds * assets[r.releaseAssetId].sampleRate * rate);
  }
  return required;
}
export function compareNoteRegions(midi: number, a: SampleRegion, b: SampleRegion) {
  // Explicit assignments to a single key override broader shared ranges.
  return Number(b.keyLow === b.keyHigh) - Number(a.keyLow === a.keyHigh)
    || Math.abs(midi - a.rootMidi) - Math.abs(midi - b.rootMidi)
    || a.keyHigh - a.keyLow - (b.keyHigh - b.keyLow)
    || a.velocityHigh - a.velocityLow - (b.velocityHigh - b.velocityLow)
    || a.id.localeCompare(b.id, "en");
}
export function sameRegionGroup(a:SampleRegion,b:SampleRegion){
  return (a.playbackGroup||b.playbackGroup ? !!a.playbackGroup&&a.playbackGroup===b.playbackGroup : a.rootMidi===b.rootMidi)
    &&a.keyLow===b.keyLow&&a.keyHigh===b.keyHigh&&a.velocityLow===b.velocityLow&&a.velocityHigh===b.velocityHigh;
}
export function selectRegion(
  instrument: Instrument | undefined,
  note: NoteEvent,
  seed: number,
  occurrences: Map<string, number>,
): SampleRegion | undefined {
  if (!instrument) return;
  const candidates = instrument.regions
    .filter(
      (r) =>
        r.articulation === note.articulation &&
        note.midi >= r.keyLow &&
        note.midi <= r.keyHigh &&
        note.velocity >= r.velocityLow &&
        note.velocity <= r.velocityHigh,
    )
    .sort((a, b) => compareNoteRegions(note.midi, a, b));
  const first = candidates[0];
  if (!first) return;
  const group = candidates
    .filter(r=>sameRegionGroup(r,first))
    .sort(
      (a, b) => a.roundRobin - b.roundRobin || a.id.localeCompare(b.id, "en"),
    );
  const key = JSON.stringify([
    instrument.id,
    note.articulation,
    first.playbackGroup??first.rootMidi,
    first.keyLow,
    first.keyHigh,
    first.velocityLow,
    first.velocityHigh,
  ]);
  const count = occurrences.get(key) ?? 0;
  occurrences.set(key, count + 1);
  return group[
    ((((stableHash(key) ^ seed) >>> 0) % group.length) + count) % group.length
  ];
}
export type ScoreIssue = { noteId: string; key: string };
function synthVoiceSeconds(region: SampleRegion, heldSeconds: number) {
  return region.playback === 'one-shot' ? region.releaseSeconds : heldSeconds + region.releaseSeconds;
}
export function noteEndSeconds(
  note: NoteEvent,
  region: SampleRegion | undefined,
  assets: Record<string, SampleAsset>,
  bpm: number,
) {
  const start = beatsToSeconds(note.start, bpm);
  const plan = notePerformance(note, region, bpm);
  const held = plan?.sourceHeld ?? beatsToSeconds(note.duration, bpm);
  const end = (time: number) => start + (plan ? Math.min(plan.limit, plan.outputAt(time)) : time);
  if (region?.synth || region?.soundFont) return end(synthVoiceSeconds(region, held));
  if (!region || !assets[region.assetId]) return start + held;
  const a = assets[region.assetId],
    rate = 2 ** (((region.fixedPitch ? 0 : note.midi - region.rootMidi) + region.tuneCents / 100) / 12);
  const available = ((region.gesture?.frames ?? sampleFrames(a)) - (region.sampleOffset ?? 0)) / (region.gesture?.sampleRate ?? a.sampleRate) / rate;
  if (region.playback === 'one-shot') return start + available;
  const main = region.loop
    ? held + region.releaseSeconds
    : Math.min(available, held + region.releaseSeconds);
  const release = region.releaseAssetId
    ? assets[region.releaseAssetId]
    : undefined;
  const releaseEnd = release
    ? held +
      (region.releaseVoice ? (sampleFrames(release) - region.releaseVoice.offset) / release.sampleRate
        / 2 ** ((note.midi - region.releaseVoice.rootMidi + region.releaseVoice.tuneCents / 100) / 12) : Math.min(
        region.releaseSeconds,
        sampleFrames(release) / release.sampleRate / rate,
      ))
    : 0;
  return end(Math.max(main, releaseEnd));
}
export function scoreIssues(
  score: Score,
  assets: Record<string, SampleAsset>,
  duration: number,
  seed = 0,
): ScoreIssue[] {
  const counters = new Map<string, number>(),
    issues: ScoreIssue[] = [];
  for (const n of orderedNotes(score)) {
    const inst = score.instruments.find((i) => i.id === n.instrumentId),
      r = selectRegion(inst, n, seed, counters);
    const warn = (key: string) => issues.push({ noteId: n.id, key });
    if (!inst) {
      warn("score.missingInstrument");
      continue;
    }
    if (!r) {
      warn("score.noRegion");
      continue;
    }
    if (r.synth || r.soundFont) { if (noteEndSeconds(n,r,assets,score.bpm)>duration+0.001) warn('score.tailClipped'); continue; }
    const asset = assets[r.assetId];
    if (!asset) {
      warn("score.missingSample");
      continue;
    }
    const rate = 2 ** (((r.fixedPitch ? 0 : n.midi - r.rootMidi) + r.tuneCents / 100) / 12);
    const available = ((r.gesture?.frames ?? sampleFrames(asset)) - (r.sampleOffset ?? 0)) / (r.gesture?.sampleRate ?? asset.sampleRate) / rate;
    if (r.playback !== 'one-shot' && !r.loop &&
      (notePerformance(n, r, score.bpm)?.sourceHeld ?? beatsToSeconds(n.duration, score.bpm)) > available)
      warn("score.noSustain");
    if (noteEndSeconds(n, r, assets, score.bpm) > duration + 0.001)
      warn("score.tailClipped");
  }
  return issues;
}
const cache = new WeakMap<SampleAsset, Float32Array[]>();
/** Offline MIDI timing uses nearest frame, with ties to even as in the reference renderer. */
export function soundFontFrame(beats: number, bpm: number) {
  const value=beatsToSeconds(beats,bpm)*SOUND_FONT_RATE, lower=Math.floor(value);
  return value-lower===.5 && lower%2===0 ? lower : Math.round(value);
}
function channels(a: SampleAsset) {
  let c = cache.get(a);
  if (!c) {
    c = a.channels.map(decodeSamples);
    cache.set(a, c);
  }
  return c;
}
function read(c: Float32Array, p: number) {
  if (p < 0 || p >= c.length - 1) return 0;
  const i = Math.floor(p),
    f = p - i;
  return c[i] * (1 - f) + c[i + 1] * f;
}
export function renderScore(
  score: Score,
  assets: Record<string, SampleAsset>,
  seconds: number,
  sampleRate: number,
  seed: number,
  budget = {synthOperations:0},
) {
  for (const [id, frames] of requiredScoreAssets(score, assets, seed))
    if (assets[id].reference && embeddedFrames(assets[id]) < frames) throw Error('error.sampleUnavailable');
  return renderVoices(score, assets, seconds, sampleRate, seed, budget, new Map());
}

function renderVoices(
  score: Score, assets: Record<string, SampleAsset>, seconds: number, sampleRate: number,
  seed: number, budget: { synthOperations: number }, banks: Map<SoundFontPreset, Uint8Array>,
) {
  const left = new Float32Array(Math.round(seconds * sampleRate)),
    right = new Float32Array(left.length),
    counters = new Map<string, number>();
  const scNotes: ScNote[] = [];
  const midiParts = new Map<Instrument, Map<number, SoundFontNote[]>>();
  for (const note of orderedNotes(score)) {
    const instrument = score.instruments.find(i => i.id === note.instrumentId);
    const region = selectRegion(
      instrument,
      note,
      seed,
      counters,
    );
    const plan = notePerformance(note, region, score.bpm);
    if (plan && region && instrument) {
      // Isolate only the affected voice. Sharing a MIDI pitch wheel or resampling
      // the whole chord would also bend every other sounding note. Keep the
      // original note ID, seed and the round-robin choice made above.
      const at = Math.round(beatsToSeconds(note.start, score.bpm) * sampleRate);
      const span = noteEndSeconds(note, region, assets, score.bpm) - beatsToSeconds(note.start, score.bpm);
      const frames = Math.min(left.length - at, Math.ceil(span * sampleRate));
      if (frames <= 0) continue;
      // Include voice buffers, interpolation and independent preset startup in
      // the same budget as the underlying native renderer.
      const { sourceFrames, operations } = expressionWork(plan, frames, sampleRate,
        region.soundFont ? instrument.soundFont : undefined, assets);
      budget.synthOperations += operations;
      if (!Number.isSafeInteger(sourceFrames) || sourceFrames > 8_000_000 ||
        budget.synthOperations > 60_000_000) throw Error("error.renderBudget");
      const voice = renderVoices({
        ...score, instruments: [{ ...instrument, regions: [region] }],
        notes: [{ ...note, expression: undefined, start: 0, duration: secondsToBeats(plan.sourceHeld, score.bpm) }],
      }, assets, sourceFrames / sampleRate, sampleRate, seed, budget, banks);
      for (let i = 0; i < frames; i++) {
        const time = i / sampleRate;
        const pos = plan.sourceAt(time) * sampleRate;
        // A bounded fade also covers finite SC nodes and SoundFont tails at
        // their authored boundary. An excerpt must not fade early.
        const gain = plan.gainAt(time) * Math.min(1, Math.max(0, (span - time) / 0.003));
        left[at + i] += read(voice.left, pos) * gain;
        right[at + i] += read(voice.right, pos) * gain;
      }
      continue;
    }
    if (region?.soundFont && instrument?.soundFont) {
      let groups = midiParts.get(instrument);
      if (!groups) { groups = new Map(); midiParts.set(instrument, groups); }
      let events = groups.get(region.gainDb);
      if (!events) { events = []; groups.set(region.gainDb, events); }
      const key = instrument.soundFont.keyMap?.[String(note.midi)] ?? note.midi;
      const start = soundFontFrame(note.start, score.bpm);
      events.push({ key, start, end: Math.max(start+1, soundFontFrame(note.start+note.duration, score.bpm)), velocity: note.velocity });
      continue;
    }
    if (region?.synth) {
      const s = region.synth, defaults = s.defaults;
      // Fixed-pitch regions trigger the source at its authored tuning on any playing surface.
      const frequency = region.fixedPitch
        ? defaults.frequency * 2 ** (region.tuneCents / 1200)
        : 440 * 2 ** ((note.midi - 69 + region.tuneCents / 100) / 12);
      const held = beatsToSeconds(note.duration,score.bpm), duration = synthVoiceSeconds(region, held);
      const frames = Math.ceil(duration*sampleRate), start = Math.round(beatsToSeconds(note.start,score.bpm)*sampleRate);
      if (s.algorithm === "supercollider-v1") {
        const audible = Math.max(0,Math.min(frames,left.length-start));
        const program=s.scProgram!;
        budget.synthOperations += audible * (program.voice==="authored-v1"?Math.max(12,compileAuthoredSynth(program.source).graph.units.length):12);
        if (frames > 8_000_000 || budget.synthOperations > 60_000_000) throw Error("error.renderBudget");
        const sweep = program.voice === "authored-v1" && program.controls?.find(p=>p.bind==="endFrequency");
        const values = sweep ? {...region.synthValues,
          [sweep.variable]:frequency * (region.synthValues?.[sweep.variable] ?? defaults.endFrequency) / defaults.frequency,
        } : region.synthValues;
        if (audible) scNotes.push({
          program, synthValues:values, part:note.instrumentId, start:start/sampleRate, held, release:region.releaseSeconds,
          frequency, strength:note.velocity/127,
          gain:10**(region.gainDb/20), oneShot:region.playback==="one-shot", seed:(seed^stableHash(note.id))&65535,
        });
        continue;
      }
      const cost=s.program?compileExpression(s.program.expression,s.program.parameters.map(p=>p.variable)).cost:4;
      budget.synthOperations+=Math.min(frames,Math.max(0,left.length-start))*cost;
      if (frames > 8_000_000 || budget.synthOperations>60_000_000) throw Error('error.renderBudget');
      const random = rng((seed ^ stableHash(note.id))>>>0), expression = expressionVoice(s,region.synthValues,random,frames);
      const gain = (note.velocity/127)*10**(region.gainDb/20);
      const alpha = 1-Math.exp(-2*Math.PI*Math.min(defaults.cutoff,sampleRate*0.45)/sampleRate);
      let phase=0, filter=0, previous=0, dcPrevious=0;
      for(let i=0;i<frames && start+i<left.length;i++) {
        const t=i/sampleRate; phase=(phase+Math.min(frequency,sampleRate*0.45)/sampleRate)%1;
        const raw=expression ? expression(t,phase,frequency,duration,note.velocity/127) : synthSample('oscillator-v1',defaults.wave,phase,random);
        filter+=alpha*(raw-filter); const dc=filter-previous+0.995*dcPrevious; previous=filter;dcPrevious=dc;
        const attack=Math.min(1,t/Math.max(0.003,defaults.attack)), release=Math.min(1,Math.max(0,(duration-t)/region.releaseSeconds));
        const value=(defaults.drive ? Math.tanh(dc*(1+defaults.drive))/Math.tanh(1+defaults.drive):dc)*attack*release*Math.exp(-defaults.decay*t/duration)*gain;
        left[start+i]+=value;right[start+i]+=value;
      }
      continue;
    }
    if (!region || !assets[region.assetId]) continue;
    const asset = assets[region.assetId],
      data = channels(asset),
      releaseAsset = region.releaseAssetId
        ? assets[region.releaseAssetId]
        : undefined,
      releaseData = releaseAsset ? channels(releaseAsset) : undefined;
    const mainRate = region.gesture?.sampleRate ?? asset.sampleRate;
    const mainFrames = region.gesture?.frames ?? sampleFrames(asset);
    const step =
      (mainRate / sampleRate) *
      2 ** (((region.fixedPitch ? 0 : note.midi - region.rootMidi) + region.tuneCents / 100) / 12);
    const start = Math.round(
        beatsToSeconds(note.start, score.bpm) * sampleRate,
      ),
      held = Math.round(beatsToSeconds(note.duration, score.bpm) * sampleRate);
    const tail = Math.round(region.releaseSeconds * sampleRate),
      gain = (note.velocity / 127) * 10 ** (region.gainDb / 20),
      loop = region.playback === 'one-shot' ? undefined : region.loop;
    const oneShot = region.playback === 'one-shot';
    const releaseVoice = region.releaseVoice;
    const releaseStep = releaseVoice && releaseAsset ? releaseAsset.sampleRate / sampleRate * 2 ** ((note.midi - releaseVoice.rootMidi + releaseVoice.tuneCents / 100) / 12) : step * (releaseAsset?.sampleRate ?? mainRate) / mainRate;
    const releaseGain = releaseVoice ? (note.velocity / 127) * 10 ** ((releaseVoice.gainDb - releaseVoice.decayDbPerSecond * held / sampleRate) / 20) : gain;
    const releaseFrames = releaseVoice && releaseAsset ? Math.ceil((sampleFrames(releaseAsset) - releaseVoice.offset) / releaseStep) : tail;
    const available = Math.ceil((mainFrames - (region.sampleOffset ?? 0)) / step);
    const mainEnd = oneShot ? available : loop ? held + tail : Math.min(available, held + tail);
    const frames = !oneShot && releaseAsset ? Math.max(mainEnd, held + releaseFrames) : mainEnd;
    const gesture = region.gesture;
    budget.synthOperations += Math.min(frames, Math.max(0, left.length - start)) *
      sampleVoiceCost(region, asset.sampleRate, data.length);
    if (budget.synthOperations > 60_000_000) throw Error('error.renderBudget');
    const readers = gesture ? data.map(channel => gestureReader(channel, asset.sampleRate, gesture)) : undefined;
    let pos = region.sampleOffset ?? 0;
    for (let i = 0; i < frames && start + i < left.length; i++) {
      const off = !oneShot && i >= held;
      if (loop && pos >= loop.end)
        pos =
          loop.start +
          loop.crossfade +
          ((pos - loop.end) % (loop.end - loop.start - loop.crossfade));
      const envelope = region.envelope;
      const attackTime = envelope?.attack ?? .003;
      const envelopeTime = (envelope && !oneShot ? Math.min(i, held) : i) / sampleRate;
      const attack = attackTime === 0 ? 1 : Math.min(1, envelopeTime / attackTime);
      const decay = !envelope || envelopeTime < envelope.attack ? 1 : envelope.decay > 0
        ? Math.max(envelope.sustain, 1 - (1 - envelope.sustain) * (envelopeTime - envelope.attack) / envelope.decay) : envelope.sustain;
      const fade = off
        ? Math.max(
            0,
            1 -
              (i - held) /
                (releaseData && !releaseVoice ? Math.min(tail, sampleRate * 0.03) : tail),
          )
        : 1;
      for (let ch = 0; ch < 2; ch++) {
        const c = data[ch] ?? data[0];
        const virtual = readers?.[ch] ?? readers?.[0];
        let value = virtual ? virtual(pos) : read(c, pos);
        if (loop && pos >= loop.end - loop.crossfade) {
          const u = (pos - (loop.end - loop.crossfade)) / loop.crossfade;
          value =
            value * (1 - u) +
            (virtual ? virtual(loop.start + pos - (loop.end - loop.crossfade)) : read(c, loop.start + pos - (loop.end - loop.crossfade))) * u;
        }
        // Source-end taper also protects unlooped one-shots that run out before note-off.
        value *=
          (loop
            ? 1
            : Math.min(
                1,
                Math.max(0, (mainFrames - 1 - pos) / (step * sampleRate * 0.005)),
              )) *
          attack *
          decay *
          fade;
        value *= gain;
        if (off && releaseData && releaseAsset) {
          const p =
              (releaseVoice?.offset ?? 0) + (i - held) * releaseStep,
            rc = releaseData[ch] ?? releaseData[0];
          value +=
            read(rc, p) * releaseGain *
            Math.min(
              1,
              (i - held) / (sampleRate * 0.003),
              Math.max(0, (held + releaseFrames - i) / (sampleRate * 0.005)),
              Math.max(
                0,
                (rc.length - 1 - p) /
                  (releaseStep * sampleRate * 0.005),
              ),
            );
        }
        (ch === 0 ? left : right)[start + i] += value;
      }
      pos += step;
    }
  }
  for (const [instrument, levels] of midiParts) {
    const preset = instrument.soundFont!;
    let bytes = banks.get(preset);
    if (!bytes) {
      bytes = assembleSoundFont(preset, id => channels(assets[id])[0]);
      banks.set(preset, bytes);
    }
    const ratio = SOUND_FONT_RATE / sampleRate;
    const frames = Math.ceil(left.length * ratio);
    for (const [gainDb, events] of levels) {
      budget.synthOperations += frames * 4;
      if (budget.synthOperations > 60_000_000) throw Error("error.renderBudget");
      const pcm = renderSoundFont(bytes, preset.bank, preset.program, events, frames);
      const gain = 10 ** ((gainDb + (preset.presentationGainDb ?? 0)) / 20) / 32768;
      for (let i=0; i<left.length; i++) {
        const pos = i * ratio, j = Math.floor(pos), frac = pos-j;
        const next = Math.min(j+1,frames-1);
        left[i] += gain * (pcm[2*j] + frac*(pcm[2*next]-pcm[2*j]));
        right[i] += gain * (pcm[2*j+1] + frac*(pcm[2*next+1]-pcm[2*j+1]));
      }
    }
  }
  mixScNotes(scNotes,sampleRate,left,right);
  return { left, right };
}
export function importNoteEvents(
  raw: unknown,
  score: Score,
  instrumentId: string,
  articulation: string,
): Score {
  const r = raw as {
    schema?: string;
    format?: string;
    bpm?: number;
    notes?: Array<Record<string, unknown>>;
  };
  if (!r || !Array.isArray(r.notes) || r.notes.length > MAX_SCORE_NOTES)
    throw Error("score.invalid");
  if (r.schema === "momo.note-events/v1")
    return {
      ...score,
      bpm: r.bpm as number,
      notes: r.notes.map(n => {
        if (n?.performanceData !== undefined) validatePerformanceObject(n.performanceData, eventDataLimits);
        if (n?.expression !== undefined && !isNoteExpression(n.expression)) throw Error("score.invalid");
        return structuredClone(n);
      }) as NoteEvent[],
    };
  if (r.format !== "melody-design/recipe-v1") throw Error("score.invalid");
  return {
    ...score,
    notes: r.notes.map((n, i) => ({
      id: `note-${i + 1}`,
      instrumentId,
      midi: n.midi as number,
      velocity: n.velocity as number,
      start: secondsToBeats(n.startSeconds as number, score.bpm),
      duration: secondsToBeats(n.durationSeconds as number, score.bpm),
      articulation,
    })),
  };
}
