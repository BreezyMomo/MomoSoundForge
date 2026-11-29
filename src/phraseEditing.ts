import {
  beatsToSeconds,
  MAX_SCORE_NOTES,
  type Instrument,
  type NoteEvent,
} from "./instruments";
import { uid, type Project } from "./model";
import {
  noteTrackDefinition,
  type InstrumentDefinition,
} from "./soundDefinitions";
import { BASIC_SYNTH, type SynthDefinition } from "./synthesizers";
import { t } from "./i18n";
import { scProgram } from "./supercollider/program";

export const PHRASE_BEATS = 8;
export type StarterVoice = "drum" | "flute";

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

export function playableKeys(instrument: Instrument) {
  const pitches = new Set<number>();
  for (const r of instrument.regions)
    for (let midi = r.keyLow; midi <= r.keyHigh; midi++) pitches.add(midi);
  return [...pitches].sort((a, b) => a - b);
}

/** Fit as much of the current phrase as possible in the eight audition rows. */
export function phrasePitchOffset(
  pitches: number[],
  notes: NoteEvent[],
  instrumentId?: string,
) {
  if (pitches.length <= 8) return 0;
  const middleC = pitches.findIndex((midi) => midi >= 60);
  const max = pitches.length - 8;
  let offset = middleC < 0 ? max : Math.min(middleC, max);
  const count = new Map<number, number>();
  for (const note of notes) {
    if (note.instrumentId === instrumentId)
      count.set(note.midi, (count.get(note.midi) ?? 0) + 1);
  }
  const visible = (start: number) =>
    pitches
      .slice(start, start + 8)
      .reduce((sum, midi) => sum + (count.get(midi) ?? 0), 0);
  let best = visible(offset);
  for (let start = 0; start <= max; start++) {
    const hits = visible(start);
    if (hits > best) {
      best = hits;
      offset = start;
    }
  }
  return offset;
}

/** Show the melody together. Keep nearby playable pitches when they fit,
 * and fold unused gaps when the part spans several octaves. */
export function melodyPitchRows(pitches: number[], notes: NoteEvent[], instrumentId?: string) {
  const used = [...new Set(notes.filter(n => n.instrumentId === instrumentId).map(n => n.midi))].sort((a, b) => a - b);
  const span = used.length ? pitches.filter(p => p >= used[0] && p <= used[used.length - 1]) : [];
  if (span.length > 9) return used;
  if (span.length >= 8) return span;
  const first = phrasePitchOffset(pitches, notes, instrumentId);
  return pitches.slice(first, first + 8);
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
