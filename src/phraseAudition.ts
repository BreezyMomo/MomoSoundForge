import type { PlayerInput } from "./model";
import { scoreBeatAtTime, scoreTimeAtBeat } from "./noteEditing";
import { PHRASE_BEATS } from "./phraseEditing";

export type PhrasePosition = { start: number; cycleOffset: number };

/** Use the same four-beat bar as the note grid. A silent bar falls back to
 * the nearest playable note of this voice, never another instrument's part. */
export function phraseAtCue(layer: PlayerInput, cue: number | null, voiceId?: string): PhrasePosition | undefined {
  const score = layer.player.score;
  if (!score?.notes.length) return;
  const seconds = (layer.sourceEnd - layer.sourceStart) / layer.speed;
  if (seconds <= 0) return;
  const inside = cue !== null && cue >= layer.start && cue < layer.start + layer.duration;
  const time = inside ? cue : layer.start;
  const current = layer.loop ? Math.floor((time - layer.start) / seconds) * seconds : 0;
  // The last pass may stop before the first note. At most one full pass is needed.
  for (const cycleOffset of current > 0 ? [current, 0] : [0]) {
    const width = Math.min(seconds, layer.duration - cycleOffset) * layer.speed;
    const low = (layer.reverse ? layer.sourceEnd - width : layer.sourceStart) * score.bpm / 60;
    const high = (layer.reverse ? layer.sourceEnd : layer.sourceStart + width) * score.bpm / 60;
    const notes = score.notes.filter(n => (!voiceId || n.instrumentId === voiceId)
      && n.start < high && n.start + n.duration > low);
    if (!notes.length) continue;
    const beat = scoreBeatAtTime(layer, time);
    let start = Math.floor(beat / 4) * 4;
    if (!notes.some(n => n.start < start + PHRASE_BEATS && n.start + n.duration > start)) {
      const nearest = notes.reduce((a, b) => Math.abs(a.start - beat) <= Math.abs(b.start - beat) ? a : b);
      start = Math.floor(Math.max(low, nearest.start) / 4) * 4;
    }
    return { start, cycleOffset };
  }
}

/** Clamp both ends to the selected pass so a trim cannot leak a neighbouring repeat. */
export function phraseTimes(layer: PlayerInput, phrase: PhrasePosition) {
  const left = layer.start + phrase.cycleOffset;
  const right = Math.min(layer.start + layer.duration, left + (layer.sourceEnd - layer.sourceStart) / layer.speed);
  const edge = (beat: number) => Math.max(left, Math.min(right, scoreTimeAtBeat(layer, beat, phrase.cycleOffset)));
  const a = edge(phrase.start), b = edge(phrase.start + PHRASE_BEATS);
  return { start: Math.min(a, b), end: Math.max(a, b) };
}
