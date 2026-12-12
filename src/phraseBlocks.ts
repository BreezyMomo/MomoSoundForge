import { boundControl, resolveControls } from "./advanced";
import {
  MAX_SCORE_NOTES, MAX_TOTAL_NOTES, beatsToSeconds, noteEndSeconds, scoreRegions,
  secondsToBeats, type NoteEvent,
} from "./instruments";
import { uid, updateProjectAtPath, type PlayerInput, type Project } from "./model";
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
export type EmptyPhraseDraft = {
  issue: null;
  /** Discard this draft if the current document changes before the first edit. */
  base: Project;
  range: TimeRange;
  layer: PlayerInput;
  parent: Project;
  beat: number;
  apply: (notes: NoteEvent[], endBeat: number) => Project;
};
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

export function noteCount(project: Project): number {
  return project.inputs.reduce((sum, { player }) =>
    sum + (player.score?.notes.length ?? 0) + (player.mix ? noteCount(player.mix) : 0), 0);
}

type Row = NonNullable<ReturnType<typeof projectTrack>>;
type Placement = { issue: PhraseBlockIssue } | {
  issue: null;
  /** Extra source beats inserted before all original notes. */
  leadingBeats: number;
  withNotes: (notes: NoteEvent[]) => Project;
};

/** Size the clip once for the entire edit, preserving intentional trims on either side. */
function placeRange(
  track: PhraseTrack, row: Row, target: TimeRange, first: number, requiredEnd: number,
): Placement {
  const { layer, parent, score, placed, duration } = row;
  const time = (beat: number) => scoreTimeAtBeat(layer, beat, track.offset);
  if (first < track.offset - EPSILON) return { issue: "phraseBlock.before" };
  if (track.audible && (first < track.audible.start - EPSILON || requiredEnd > track.audible.end + EPSILON))
    return { issue: "phraseBlock.group" };
  const padLeft = first < placed - EPSILON ? placed - Math.max(target.start, track.offset) : 0;
  if (padLeft > 0 && layer.sourceStart > EPSILON) return { issue: "phraseBlock.trimmed" };
  const bodyEnd = placed + (layer.player.duration - layer.sourceStart) / layer.speed;
  const clipEnd = placed + layer.duration;
  const followsEnd = Math.abs(layer.duration * layer.speed - (layer.sourceEnd - layer.sourceStart)) < 1e-6 &&
    (Math.abs(layer.sourceEnd - layer.player.duration) < 1e-6 ||
     Math.abs(layer.sourceEnd - playerDuration(layer.player)) < 1e-6);
  const trimmed = !followsEnd || clipEnd > duration + EPSILON;
  if (padLeft > 0 && (trimmed || score.notes.some(n => time(n.start) >= bodyEnd - EPSILON)))
    return { issue: "phraseBlock.trimmed" };
  if (trimmed && requiredEnd > Math.min(bodyEnd, clipEnd, duration) + EPSILON)
    return { issue: "phraseBlock.trimmed" };
  const padRight = trimmed ? 0 : Math.max(0, target.end - bodyEnd, requiredEnd - bodyEnd);
  if (padRight > EPSILON && clipEnd + padRight > MAX_SLOTS * row.width + EPSILON)
    return { issue: "phraseBlock.range" };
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
  return {
    issue: null,
    leadingBeats: secondsToBeats(padLeft * layer.speed, score.bpm),
    withNotes(notes) {
      const updated = {
        ...layer, start: nextStart, duration: nextDuration, sourceEnd: layer.sourceEnd + padSeconds,
        player: { ...layer.player, duration: layer.player.duration + padSeconds, score: { ...score, notes } },
      };
      return {
        ...parent,
        duration: grow ? nextStart + nextDuration : parent.duration,
        inputs: parent.inputs.map(l => l.id === updated.id ? updated : l),
      };
    },
  };
}

function shift(note: NoteEvent, beats: number): NoteEvent {
  return beats ? { ...note, start: Math.max(0, note.start + beats) } : note;
}

/** Move or copy a same-track selection as a unit. Unselected gaps remain available to other notes. */
export function planPhraseBlocks(
  track: PhraseTrack, fromBars: readonly number[], toBar: number, mode: "move" | "copy",
): PhrasePlan {
  const row = projectTrack(track);
  if (!row) return { issue: "phraseBlock.range" };
  const { blocks, sources, layer, parent, score, width, bars, placed } = row;
  const selection = [...new Set(fromBars)].sort((a, b) => a - b);
  if (!selection.length) return { issue: "phraseBlock.empty" };
  const lastBar = toBar + selection[selection.length - 1] - selection[0];
  if ((mode !== "copy" && mode !== "move") || !Number.isInteger(toBar / bars) || toBar < 0 ||
      (toBar - selection[0]) / bars > blocks.length || lastBar / bars >= MAX_SLOTS)
    return { issue: "phraseBlock.range" };
  const target = toBar / bars * width;
  const delta = (toBar - selection[0]) / bars * width;
  const time = (beat: number) => scoreTimeAtBeat(layer, beat, track.offset);
  const phrase: NoteEvent[] = [];
  const destinations: TimeRange[] = [];
  for (const bar of selection) {
    const block = blocks[bar / bars];
    if (!block) return { issue: "phraseBlock.range" };
    if (block.issue) return { issue: block.issue };
    const notes = sources.get(bar);
    if (!notes?.length) return { issue: "phraseBlock.empty" };
    phrase.push(...notes);
    const start = block.start + delta;
    const end = Math.max(start + width, ...notes.map(n => time(n.start + n.duration) + delta));
    destinations.push({ start, end });
  }
  if (selection[0] === toBar) return { issue: "phraseBlock.same" };
  if (mode === "copy" && (score.notes.length + phrase.length > MAX_SCORE_NOTES ||
      noteCount(track.project) + phrase.length > MAX_TOTAL_NOTES)) return { issue: "phraseBlock.limit" };
  const moving = new Set(mode === "move" ? phrase : []);
  const regions = scoreRegions(score, layer.player.noiseSeed);
  // Exclude all moved attacks at once, including overlapping source/destination slots.
  for (const note of score.notes) {
    if (moving.has(note)) continue;
    const onset = time(note.start);
    const held = regions.get(note.id)?.playback === "one-shot" ? onset : time(note.start + note.duration);
    if (destinations.some(({ start, end }) => onset < end - EPSILON &&
        (onset >= start - EPSILON || held > start + EPSILON))) return { issue: "phraseBlock.occupied" };
  }
  const first = Math.min(...phrase.map(note => time(note.start))) + delta;
  const requiredEnd = Math.max(...phrase.map(note => {
    const release = noteEndSeconds(note, regions.get(note.id), parent.assets, score.bpm);
    const natural = placed + (Math.min(release, layer.player.duration) - layer.sourceStart) / layer.speed;
    return Math.max(natural, time(note.start + note.duration));
  })) + delta;
  const span = placeRange(track, row, { start: target, end: (lastBar / bars + 1) * width }, first, requiredEnd);
  if (span.issue) return span;
  const displacement = secondsToBeats(delta * layer.speed, score.bpm) + span.leadingBeats;
  return { issue: null, apply: () => {
    const notes = score.notes.map(n => shift(n, moving.has(n) ? displacement : span.leadingBeats));
    if (mode === "copy") for (const note of phrase)
      notes.push({ ...shift(structuredClone(note), displacement), id: uid() });
    return updateProjectAtPath(track.project, track.address.path, () => span.withNotes(notes));
  } };
}

export function planPhraseBlock(
  track: PhraseTrack, fromBar: number, toBar: number, mode: "move" | "copy",
): PhrasePlan {
  return planPhraseBlocks(track, [fromBar], toBar, mode);
}

/** The grid needs real source beats even to the left of a late entrance.
 * Project a temporary clip there, without changing the document or its undo history. */
export function planEmptyPhrase(
  track: PhraseTrack, barIndex: number,
): EmptyPhraseDraft | { issue: PhraseBlockIssue } {
  const row = projectTrack(track);
  if (!row) return { issue: "phraseBlock.range" };
  const { layer, score, bars, placed } = row;
  const block = row.blocks[barIndex / bars];
  if (!block) return { issue: "phraseBlock.range" };
  if (block.issue) return { issue: block.issue };
  if (block.noteCount) return { issue: "phraseBlock.occupied" };
  const total = noteCount(track.project);
  if (score.notes.length >= MAX_SCORE_NOTES || total >= MAX_TOTAL_NOTES) return { issue: "phraseBlock.limit" };
  const start = Math.max(block.start, track.offset);
  if (start >= block.end - EPSILON) return { issue: "phraseBlock.before" };
  const preview = placeRange(track, row, { start, end: block.end }, start, block.end);
  if (preview.issue) return preview;
  const displayed = score.notes.map(n => shift(n, preview.leadingBeats));
  const parent = preview.withNotes(displayed);
  const temporary = parent.inputs.find(l => l.id === layer.id)!;
  const time = (beat: number) => scoreTimeAtBeat(temporary, beat, track.offset);
  const byId = new Map(displayed.map((n, i) => [n.id, { display: n, original: score.notes[i] }]));
  return {
    issue: null, base: track.project, parent, layer: temporary, range: { start, end: block.end },
    beat: Math.max(0, scoreBeatAtTime(temporary, start, track.offset)),
    apply(notes, endBeat) {
      if (notes.length > MAX_SCORE_NOTES || total - score.notes.length + notes.length > MAX_TOTAL_NOTES)
        throw Error("phraseBlock.limit");
      if (!Number.isFinite(endBeat) || new Set(notes.map(n => n.id)).size !== notes.length)
        throw Error("phraseBlock.range");
      if (notes.length === displayed.length && notes.every((n, i) => displayed[i] === n)) return track.project;
      // Recompute padding from the actual edit. Changing a prior note's strength
      // or removing one must not commit the empty space used to open the grid.
      const timed = notes.filter(n => {
        const prior = byId.get(n.id)?.display;
        return !prior || n.start !== prior.start || n.duration > prior.duration;
      });
      const first = timed.length ? Math.min(...timed.map(n => time(n.start))) : placed;
      const end = timed.length ? Math.max(...timed.map(n => time(n.start + n.duration))) : placed;
      if (!Number.isFinite(first) || !Number.isFinite(end) || first < Math.min(start, placed) - EPSILON)
        throw Error("phraseBlock.range");
      const target = {
        start: Math.min(start, first),
        end: timed.length ? Math.max(end, Math.min(block.end, time(endBeat))) : placed,
      };
      const span = placeRange(track, row, target, first, end);
      if (span.issue) throw Error(span.issue);
      const committed = notes.map(n => {
        const prior = byId.get(n.id);
        if (prior && prior.display.start === n.start) {
          const original = n === prior.display ? prior.original : { ...n, start: prior.original.start };
          return shift(original, span.leadingBeats);
        }
        return shift(n, span.leadingBeats - preview.leadingBeats);
      });
      return updateProjectAtPath(track.project, track.address.path, () => span.withNotes(committed));
    },
  };
}
