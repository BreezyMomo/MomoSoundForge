import { sourceTime } from "./playerPlayback";
import { clamp, type PlayerInput } from "./model";
import { beatsToSeconds, secondsToBeats, type NoteEvent } from "./instruments";

export const pitchName = (midi: number) =>
  `${["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"][midi % 12]}${Math.floor(midi / 12) - 1}`;

/** Edit in source beats; the clip's stretch, trim and reverse stay independent. */
export function editNote(
  note: NoteEvent,
  mode: "move" | "resize",
  beats: number,
  semitones: number,
  bpm: number,
  snap: number,
): NoteEvent {
  const quantize = (v: number) =>
    snap ? Math.round(v / snap) * snap : Math.round(v * 1000) / 1000;
  const next =
    mode === "resize"
      ? { ...note, duration: Math.max(0.005, quantize(note.duration + beats)) }
      : {
          ...note,
          start: Math.max(0, quantize(note.start + beats)),
          midi: clamp(note.midi + Math.round(semitones), 0, 127),
        };
  return Number.isFinite(beatsToSeconds(next.start + next.duration, bpm)) &&
    Number.isFinite(next.midi)
    ? next
    : note;
}

export function noteGridTicks(totalBeats: number) {
  const step = Math.max(1, Math.ceil(totalBeats / 32));
  return Array.from(
    { length: Math.min(33, Math.ceil(totalBeats / step)) },
    (_, i) => i * step,
  );
}

/** Normalized positions inside the rendered clip, including playback transforms. */
export function noteSpan(layer: PlayerInput, note: NoteEvent, visibleDuration = layer.duration) {
  const start = beatsToSeconds(note.start, layer.player.score!.bpm);
  const end = beatsToSeconds(note.start + note.duration, layer.player.score!.bpm);
  return { start: (layer.reverse ? layer.sourceEnd - end : start - layer.sourceStart) / layer.speed / visibleDuration,
    width: (end - start) / layer.speed / visibleDuration };
}
export function scoreBeatAtTime(layer: PlayerInput, time: number, offset = 0) {
  const local = time - offset - layer.start;
  const position = sourceTime(layer, local) ?? (layer.reverse ? layer.sourceEnd - local * layer.speed : layer.sourceStart + local * layer.speed);
  return secondsToBeats(position, layer.player.score!.bpm);
}
export function scoreTimeAtBeat(layer: PlayerInput, beat: number, offset = 0) {
  const position = beatsToSeconds(beat, layer.player.score!.bpm);
  return offset + layer.start + (layer.reverse ? layer.sourceEnd - position : position - layer.sourceStart) / layer.speed;
}
