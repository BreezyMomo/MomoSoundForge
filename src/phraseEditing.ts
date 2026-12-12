import {
  beatsToSeconds,
  secondsToBeats,
  MAX_SCORE_NOTES,
  type Instrument,
  type NoteEvent,
  type SampleRegion,
} from "./instruments";
import { rng, stableHash, uid, type PlayerInput, type Project } from "./model";
import { canExtendScore } from "./trackGridTime";
import {
  noteTrackDefinition,
  type InstrumentDefinition,
} from "./soundDefinitions";
import { BASIC_SYNTH, type SynthDefinition } from "./synthesizers";
import { t } from "./i18n";
import { scProgram } from "./supercollider/program";
import type { ChordAction } from "./instrumentActions";

export const PHRASE_BEATS = 8;
export type StarterVoice = "drum" | "flute";

/** Keep the same playable regions and apply one seeded velocity change per chord. */
function phraseVelocityChanges(notes: NoteEvent[], voice: Instrument | undefined, seed: number) {
  const limits = new Map<number, { down: number; up: number }>();
  const changes = new Map<number, number>();
  if (!voice) return changes;
  for (const { start, midi, velocity, articulation } of notes) {
    const amount = Math.floor(velocity * 0.05);
    let low = velocity - amount, high = velocity + amount, playable = false;
    // A narrower velocity assignment can override an otherwise valid broad region.
    for (const region of voice.regions) {
      if (region.articulation !== articulation || midi < region.keyLow || midi > region.keyHigh) continue;
      if (region.velocityLow > velocity) high = Math.min(high, region.velocityLow - 1);
      else if (region.velocityHigh < velocity) low = Math.max(low, region.velocityHigh + 1);
      else {
        playable = true;
        low = Math.max(low, region.velocityLow);
        high = Math.min(high, region.velocityHigh);
      }
    }
    const chord = limits.get(start) ?? { down: amount, up: amount };
    limits.set(start, {
      down: playable ? Math.min(chord.down, velocity - low) : 0,
      up: playable ? Math.min(chord.up, high - velocity) : 0,
    });
  }
  for (const [start, { down, up }] of limits) {
    if (!down && !up) continue;
    const random = rng(stableHash(String(start)) ^ seed);
    const louder = !down || (up > 0 && random() < 0.5);
    const amount = Math.ceil((louder ? up : down) * (0.5 + random() * 0.5));
    changes.set(start, louder ? amount : -amount);
  }
  return changes;
}

/** Copy attacks in the grid's current eight beats. Never merge into an occupied part. */
export function planPhraseCopy(
  layer: PlayerInput,
  instrumentId: string,
  start: number,
  regions: ReadonlyMap<string, SampleRegion | undefined>,
  projectDuration: number,
) {
  const score = layer.player.score!;
  if (layer.loop || layer.reverse) return { issue: "grid.copyPlayback" } as const;
  const next = start + PHRASE_BEATS, end = next + PHRASE_BEATS;
  const last = Math.min(layer.player.duration, layer.sourceEnd, layer.sourceStart + layer.duration * layer.speed);
  if (start < secondsToBeats(layer.sourceStart, score.bpm) - 1e-7 ||
      layer.start + layer.duration > projectDuration + 1e-6 ||
      (!canExtendScore(layer) && end > secondsToBeats(last, score.bpm) + 1e-7))
    return { issue: "grid.copyTrimmed" } as const;
  const part = score.notes.filter(note => note.instrumentId === instrumentId);
  const phrase = part.filter(note => note.start >= start && note.start < next);
  if (!phrase.length) return { issue: "grid.copyEmpty" } as const;
  if (part.some(note => note.start < end && (note.start >= next ||
      (regions.get(note.id)?.playback !== "one-shot" && note.start + note.duration > next + 1e-7))))
    return { issue: "grid.copyOccupied" } as const;
  if (score.notes.length + phrase.length > MAX_SCORE_NOTES) return { issue: "grid.copyLimit" } as const;
  const changes = phraseVelocityChanges(phrase, score.instruments.find(i => i.id === instrumentId), layer.player.noiseSeed);
  return {
    issue: null,
    end,
    canVary: changes.size > 0,
    duplicate: (vary = false) => phrase.map(note => ({
      ...structuredClone(note), id: uid(), start: note.start + PHRASE_BEATS,
      velocity: note.velocity + (vary ? changes.get(note.start) ?? 0 : 0),
    })),
  } as const;
}

// Construct an editable instrument on demand, without populating or fetching a library.
export function createStarterVoice(voice: StarterVoice, performance: NoteEvent[] = []): InstrumentDefinition {
  const drum = voice === "drum";
  const name = t("phrase." + voice);
  const synth: SynthDefinition = {
    ...BASIC_SYNTH,
    id: uid(),
    name,
    algorithm: "supercollider-v1",
    scProgram: scProgram(drum ? "steelTongue" : "bambooDizi"),
    defaults: {
      ...BASIC_SYNTH.defaults,
      frequency: 440, endFrequency: 440,
      attack: 0,
      decay: 0,
      cutoff: drum ? 4800 : 3300,
      release: drum ? 4.5 : 0.17,
    },
  };
  const d = noteTrackDefinition(synth);
  if (drum) d.instrument.performance = {kind: "pitch", settings: {chordAction: "sequential-strike"}};
  const first = d.instrument.regions[0];
  const pitches = [60, 62, 64, 65, 67, 69, 71, 72];
  d.instrument.keyRange = { low: 60, high: drum ? 72 : 84 };
  d.instrument.regions = drum
    ? pitches.map((midi) => ({
        ...first,
        id: uid(),
        keyLow: midi,
        keyHigh: midi,
        playback: "one-shot",
        releaseSeconds: 4.5,
      }))
    : [{ ...first, keyLow: 60, keyHigh: 84, releaseSeconds: 0.17 }];
  // Adapt the fresh preset to the target phrase. Keep the authored pitches and articulation labels in the score.
  const low = drum ? 37 : 49, high = 90;
  for (const note of performance) {
    if (note.midi < low || note.midi > high || d.instrument.regions.some(r =>
      r.articulation === note.articulation && r.keyLow <= note.midi && note.midi <= r.keyHigh)) continue;
    d.instrument.regions.push({...d.instrument.regions[0],id:uid(),keyLow:note.midi,keyHigh:note.midi,articulation:note.articulation});
    d.instrument.keyRange.low=Math.min(d.instrument.keyRange.low,note.midi);
    d.instrument.keyRange.high=Math.max(d.instrument.keyRange.high,note.midi);
  }
  return d;
}

export function playableKeys(instrument: Instrument, orderedRows?: number[]) {
  const pitches = new Set<number>();
  for (const r of instrument.regions)
    for (let midi = r.keyLow; midi <= r.keyHigh; midi++) pitches.add(midi);
  return orderedRows ? orderedRows.filter(midi => pitches.has(midi)) : [...pitches].sort((a, b) => a - b);
}

/** Fit the phrase without changing the distance between adjacent semitones. */
export function melodyPitchRows(pitches: number[], notes: NoteEvent[], instrumentId?: string) {
  if (!pitches.length) return [];
  const low = pitches[0], high = pitches[pitches.length - 1];
  const used = notes.filter(n => n.instrumentId === instrumentId).map(n => n.midi);
  const nearestToC = pitches.reduce((a,b) => Math.abs(b - 60) < Math.abs(a - 60) ? b : a);
  const anchor = used.length ? Math.min(...used) - 1 : nearestToC;
  const top = used.length ? Math.max(...used) + 1 : anchor + 7;
  const first = Math.max(low, Math.min(anchor, high - 7));
  const last = Math.min(high, Math.max(first + 7, top));
  return Array.from({length: last - first + 1}, (_, i) => first + i);
}

export function padNote(
  instrument: Instrument,
  midi: number,
  start: number,
): NoteEvent {
  const matches = instrument.regions.filter(
    (r) => r.keyLow <= midi && midi <= r.keyHigh,
  );
  const region =
    matches.find((r) => r.velocityLow <= 88 && r.velocityHigh >= 88) ??
    matches[0];
  if (!region) throw Error("roll.unmapped");
  return {
    id: uid(),
    instrumentId: instrument.id,
    midi,
    start,
    duration: 1,
    velocity: Math.max(region.velocityLow, Math.min(88, region.velocityHigh)),
    articulation: region.articulation,
  };
}

/** Carry the performance across named rows, using a playable style and strength at the destination. */
export function moveNoteToLane(instrument: Instrument, note: NoteEvent, midi: number): NoteEvent {
  if (midi === note.midi) return note;
  const regions = instrument.regions.filter(r => r.keyLow <= midi && midi <= r.keyHigh);
  if (!regions.length) return note;
  const sameStyle = regions.filter(r => r.articulation === note.articulation);
  const choices = sameStyle.length ? sameStyle : regions;
  const distance = (r: Instrument["regions"][number]) =>
    Math.max(r.velocityLow - note.velocity, note.velocity - r.velocityHigh, 0);
  const region = choices.reduce((a, b) => distance(b) < distance(a) ? b : a);
  return {
    ...note, midi, articulation: region.articulation,
    velocity: Math.min(region.velocityHigh, Math.max(region.velocityLow, note.velocity)),
  };
}

export function chordAtNote(notes: NoteEvent[], selected: NoteEvent, regions: ReadonlyMap<string, SampleRegion | undefined>): NoteEvent[] {
  if (!regions.get(selected.id)) return [];
  const notesAtStart = notes.filter(note =>
    note.instrumentId === selected.instrumentId && Math.abs(note.start - selected.start) < 1e-7 && regions.get(note.id));
  return notesAtStart.some(note => note.midi !== selected.midi) ? notesAtStart : [];
}

export const chordSpacingMs = {
  strum: 20,
  'sequential-strike': 60,
  arpeggiate: 100,
  'sequential-pluck': 45,
} satisfies Record<ChordAction, number>;

/** Shift note attacks on the current timeline. Unisons keep their shared attack. */
export function spreadChord(chord: NoteEvent[], secondsPerBeat: number, action: ChordAction, direction: 'ascending' | 'descending') {
  const pitches = [...new Set(chord.map(note => note.midi))].sort((a, b) => a - b);
  if (pitches.length < 2) return chord;
  if (direction === 'descending') pitches.reverse();
  const start = Math.min(...chord.map(note => note.start));
  const step = chordSpacingMs[action] / 1000 / secondsPerBeat;
  const attacks = new Map(pitches.map((midi, index) => [midi, start + index * step]));
  return chord.map(note => ({...note, start: attacks.get(note.midi)!}));
}

// Preserve intentional trims and speed changes. Extend the untrimmed right edge when composing past it.
export function writePhrase(
  project: Project,
  layerId: string,
  notes: NoteEvent[],
  endBeat: number,
): Project {
  const layer = project.inputs.find((l) => l.id === layerId);
  if (!layer?.player.score || notes.length > MAX_SCORE_NOTES)
    throw Error("score.invalid");
  const score = { ...layer.player.score, notes };
  const duration = Math.max(
    layer.player.duration,
    beatsToSeconds(endBeat, score.bpm),
  );
  const grows =
    duration > layer.player.duration &&
    Math.abs(layer.sourceEnd - layer.player.duration) < 0.001 &&
    !layer.reverse &&
    !layer.loop;
  const length = grows
    ? layer.duration + (duration - layer.player.duration) / layer.speed
    : layer.duration;
  const updated = {
    ...layer,
    duration: length,
    sourceEnd: grows ? duration : layer.sourceEnd,
    player: { ...layer.player, duration, score },
  };
  return {
    ...project,
    duration: Math.max(project.duration, layer.start + length),
    inputs: project.inputs.map((l) => (l.id === layerId ? updated : l)),
  };
}
