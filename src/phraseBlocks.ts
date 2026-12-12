import { boundControl, resolveControls } from "./advanced";
import {
  MAX_SCORE_NOTES, MAX_TOTAL_NOTES, beatsToSeconds, noteEndSeconds, scoreRegions,
  secondsToBeats, type NoteEvent,
} from "./instruments";
import { uid, updateProjectAtPath, type Project } from "./model";
import type { NodeAddress } from "./nodeTree";
import { scoreBeatAtTime, scoreTimeAtBeat } from "./noteEditing";
import type { PHRASE_BLOCK_MESSAGES } from "./phraseBlockMessages";
import { hasTimeTransform, playerDuration, type TimeRange } from "./playerPlayback";
import { placedSpan, trackBeatWindows } from "./trackGridTime";

export type PhraseBars = 1 | 2 | 4;
export type PhraseBlockIssue = keyof typeof PHRASE_BLOCK_MESSAGES;
export type PhraseTrack = {
  project: Project;
  address: NodeAddress;
  /** Parent's origin on the displayed timeline, before adding the clip's own start. */
  offset: number;
  bpm: number;
  bars?: PhraseBars;
  duration?: number;
  audible?: TimeRange;
  viewPath?: string[];
};
export type PhraseBlock = {
  /** Zero-based start bar, aligned to the displayed timeline rather than the clip. */
  barIndex: number;
  start: number;
  end: number;
  /** Source beat to open in the note editor. */
  beat: number;
  noteCount: number;
  notes: { start: number; end: number; midi: number }[];
  issue: PhraseBlockIssue | null;
};
type PhrasePlan = { issue: PhraseBlockIssue } | { issue: null; apply: () => Project };
const EPSILON = 1e-8;
const MAX_SLOTS = 1024;

function projectTrack(track: PhraseTrack) {
  const { project, address, offset, viewPath = [], bpm, bars = 2 } = track;
  if (!Number.isFinite(offset) || !Number.isFinite(bpm) || bpm <= 0 ||
      ![1, 2, 4].includes(bars) || viewPath.some((id, i) => id !== address.path[i])) return;
  let parent = project, duration = project.duration;
  let origin = 0, viewOrigin = 0, outerEnd = Infinity;
  let issue: PhraseBlockIssue | null = null;
  for (const [i, id] of address.path.entries()) {
    const group = parent.inputs.find(layer => layer.id === id);
    if (!group?.player.mix) return;
    if (hasTimeTransform(group)) issue = "phraseBlock.group";
    if (boundControl(parent, id, "start")) issue = "phraseBlock.controlled";
    // An outer work can deliberately cut a group short. Carry its edge into
    // the local ruler too, without blocking edits that still fit before it.
    if (parent.inputs.some(l => l.start + l.duration > parent.duration + EPSILON))
      outerEnd = Math.min(outerEnd, origin + parent.duration);
    origin += group.start;
    parent = group.player.mix;
    if (i + 1 === viewPath.length) {
      duration = parent.duration;
      viewOrigin = origin;
    }
  }
  const trimEnd = issue ? Infinity : outerEnd - viewOrigin;
  duration = track.duration ?? duration;
  const controlled = boundControl(parent, address.id, "start");
  if (controlled) issue = "phraseBlock.controlled";
  const layer = (controlled ? resolveControls(parent) : parent).inputs.find(l => l.id === address.id);
  const score = layer?.player.score;
  if (!layer || !score || !Number.isFinite(layer.speed) || layer.speed <= 0) return;
  if (layer.loop) issue = "phraseBlock.loop";
  else if (layer.reverse) issue = "phraseBlock.reverse";
  const barSeconds = beatsToSeconds(4, bpm), width = barSeconds * bars;
  const count = Math.ceil((duration - EPSILON) / width);
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_SLOTS) return;
  const placed = offset + layer.start;
  const from = Math.max(0, placed, track.audible?.start ?? 0);
  const to = Math.min(duration, placed + layer.duration, track.audible?.end ?? duration, trimEnd);
  const sources = new Map<number, NoteEvent[]>();
  const blocks = Array.from({ length: count }, (_, index): PhraseBlock => {
    const start = index * width;
    return {
      barIndex: index * bars, start, end: Math.min(duration, start + width),
      beat: Math.max(0, scoreBeatAtTime(layer, Math.max(placed, start), offset)),
      issue: issue ?? (start >= trimEnd - EPSILON ? "phraseBlock.trimmed" : null),
      noteCount: 0, notes: [],
    };
  });
  // Bound the amount of work for a very short repeating sample. Repeated clips
  // are view-only, so a representative pass is enough below this resolution.
  const maxPasses = Math.min(MAX_SLOTS, Math.floor(16384 / Math.max(1, score.notes.length)));
  const resolution = layer.loop ? (to - from) / maxPasses : 0;
  const windows = trackBeatWindows(layer, offset, from, to, resolution);
  const earliest = new Map<number, number>();
  const lastBeat = secondsToBeats(layer.player.duration, score.bpm);
  for (const pass of windows) {
    // sourceEnd may include an effect tail, where the score no longer plays.
    const window = { ...pass, high: Math.min(pass.high, lastBeat) };
    for (const note of score.notes) {
      const span = placedSpan(window, note.start, note.duration);
      if (!span || span.width <= EPSILON) continue;
      const block = blocks[Math.floor((span.left + EPSILON) / width)];
      if (!block) continue;
      if (span.left < (earliest.get(block.barIndex) ?? Infinity)) {
        block.beat = Math.max(note.start, window.low);
        earliest.set(block.barIndex, span.left);
      }
      block.notes.push({
        start: Math.max(block.start, span.left),
        end: Math.min(block.end, span.left + span.width),
        midi: note.midi,
      });
      block.noteCount++;
      // A cut note is visible for context but should not silently move its hidden part.
      if (note.start < window.low - EPSILON || note.start + note.duration > window.high + EPSILON)
        block.issue ??= "phraseBlock.trimmed";
      if (!issue) {
        const attacks = sources.get(block.barIndex) ?? [];
        attacks.push(note);
        sources.set(block.barIndex, attacks);
      }
    }
  }
  return { blocks, sources, parent, layer, score, width, bars, placed, duration, trimEnd };
}

/** Timeline positions in seconds, including empty destinations and a partial final block. */
export function phraseBlocks(track: PhraseTrack): PhraseBlock[] {
  return projectTrack(track)?.blocks ?? [];
}

function noteCount(project: Project): number {
  return project.inputs.reduce((sum, { player }) =>
    sum + (player.score?.notes.length ?? 0) + (player.mix ? noteCount(player.mix) : 0), 0);
}

/** Preflight a same-track edit. Allocate new note IDs only when the user commits a copy. */
export function planPhraseBlock(
  track: PhraseTrack, fromBar: number, toBar: number, mode: "move" | "copy",
): PhrasePlan {
  const row = projectTrack(track);
  if (!row) return { issue: "phraseBlock.range" };
  const { blocks, sources, layer, parent, score, width, bars, placed, duration } = row;
  const source = blocks[fromBar / bars];
  if (!source || (mode !== "copy" && mode !== "move") || !Number.isInteger(toBar / bars) || toBar < 0 ||
      toBar / bars > blocks.length || toBar / bars >= MAX_SLOTS) return { issue: "phraseBlock.range" };
  if (source.issue) return { issue: source.issue };
  const phrase = sources.get(fromBar);
  if (!phrase?.length) return { issue: "phraseBlock.empty" };
  if (fromBar === toBar) return { issue: "phraseBlock.same" };
  if (mode === "copy" && (score.notes.length + phrase.length > MAX_SCORE_NOTES ||
      noteCount(track.project) + phrase.length > MAX_TOTAL_NOTES)) return { issue: "phraseBlock.limit" };

  const target = toBar / bars * width, delta = target - source.start;
  const time = (beat: number) => scoreTimeAtBeat(layer, beat, track.offset);
  const first = Math.min(...phrase.map(note => time(note.start))) + delta;
  const heldEnd = Math.max(...phrase.map(note => time(note.start + note.duration))) + delta;
  if (first < track.offset - EPSILON) return { issue: "phraseBlock.before" };
  if (track.audible && (first < track.audible.start - EPSILON || heldEnd > track.audible.end + EPSILON))
    return { issue: "phraseBlock.group" };
  const moving = new Set(mode === "move" ? phrase : []);
  const regions = scoreRegions(score, layer.player.noiseSeed);
  // A held note in the target or a displaced sustain reaching another phrase
  // would merge the two parts. Natural release tails are allowed to overlap.
  const occupiedUntil = Math.max(target + width, heldEnd);
  if (score.notes.some(note => !moving.has(note) &&
      time(note.start) < occupiedUntil - EPSILON &&
      (time(note.start) >= target - EPSILON ||
       (regions.get(note.id)?.playback !== "one-shot" && time(note.start + note.duration) > target + EPSILON))))
    return { issue: "phraseBlock.occupied" };

  // A phrase keeps its position inside the bar even for a late entrance,
  // mixed tempos or a sped-up clip. Never slide a deliberately cropped edge.
  const padLeft = first < placed - EPSILON ? placed - Math.max(target, track.offset) : 0;
  if (padLeft > 0 && layer.sourceStart > EPSILON) return { issue: "phraseBlock.trimmed" };
  const naturalEnd = Math.max(...phrase.map(note => {
    const release = noteEndSeconds(note, regions.get(note.id), parent.assets, score.bpm);
    return placed + (Math.min(release, layer.player.duration) - layer.sourceStart) / layer.speed;
  })) + delta;
  const bodyEnd = placed + (layer.player.duration - layer.sourceStart) / layer.speed;
  const clipEnd = placed + layer.duration;
  const followsEnd = Math.abs(layer.duration * layer.speed - (layer.sourceEnd - layer.sourceStart)) < 1e-6 &&
    (Math.abs(layer.sourceEnd - layer.player.duration) < 1e-6 ||
     Math.abs(layer.sourceEnd - playerDuration(layer.player)) < 1e-6);
  const requiredEnd = Math.max(heldEnd, naturalEnd);
  const trimmed = !followsEnd || clipEnd > duration + EPSILON;
  if (padLeft > 0 && (trimmed || score.notes.some(n => time(n.start) >= bodyEnd - EPSILON)))
    return { issue: "phraseBlock.trimmed" };
  if (trimmed && requiredEnd > Math.min(bodyEnd, clipEnd, duration) + EPSILON)
    return { issue: "phraseBlock.trimmed" };
  const padRight = trimmed ? 0 : Math.max(0, target + width - bodyEnd, requiredEnd - bodyEnd);
  if (requiredEnd > row.trimEnd + EPSILON ||
      (padRight > EPSILON && clipEnd + padRight > row.trimEnd + EPSILON))
    return { issue: "phraseBlock.trimmed" };
  if (padRight > EPSILON && score.notes.some(n => time(n.start) >= bodyEnd - EPSILON &&
      time(n.start) < bodyEnd + padRight - EPSILON)) return { issue: "phraseBlock.trimmed" };
  const padSeconds = (padLeft + padRight) * layer.speed;
  const nextDuration = layer.duration + padLeft + padRight;
  const nextStart = Math.max(0, layer.start - padLeft);
  const grow = nextStart + nextDuration > parent.duration + EPSILON && padRight > EPSILON;
  if (grow && parent.inputs.some(l => l.start + l.duration > parent.duration + EPSILON))
    return { issue: "phraseBlock.trimmed" };
  const shift = (note: NoteEvent, seconds: number) => ({
    ...note, start: Math.max(0, note.start + secondsToBeats(seconds * layer.speed, score.bpm)),
  });
  return { issue: null, apply: () => {
    const notes = score.notes.map(note => moving.has(note) ? shift(note, padLeft + delta)
      : padLeft ? shift(note, padLeft) : note);
    if (mode === "copy") for (const note of phrase)
      notes.push({ ...shift(structuredClone(note), padLeft + delta), id: uid() });
    const updated = {
      ...layer, start: nextStart, duration: nextDuration, sourceEnd: layer.sourceEnd + padSeconds,
      player: { ...layer.player, duration: layer.player.duration + padSeconds, score: { ...score, notes } },
    };
    return updateProjectAtPath(track.project, track.address.path, current => ({
      ...current,
      duration: grow ? nextStart + nextDuration : current.duration,
      inputs: current.inputs.map(l => l.id === updated.id ? updated : l),
    }));
  } };
}
