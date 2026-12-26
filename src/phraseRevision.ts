import {
  MAX_SCORE_NOTES, scoreRegions, secondsToBeats, validateScore, type NoteEvent, type Score,
} from "./instruments";
import { updateProjectAtPath, type PlayerInput, type Project } from "./model";
import { nodeParent, type NodeAddress } from "./nodeTree";
import { hasTimeTransform, type TimeRange } from "./playerPlayback";
import { boundControl } from "./advanced";
import { isNoteExpression, NOTE_EXPRESSION_SCHEMA, type NoteExpression } from "./noteExpression";

/** Both endpoints use the instrument's own beat ruler, never the work BPM. */
export type PhraseRange = NodeAddress & { fromBeat: number; toBeat: number; allPasses?: true };
type PhraseNote = Pick<NoteEvent, "id"> & Partial<Omit<NoteEvent, "expression" | "performanceData">> & {
  expression?: { [K in keyof NoteExpression]?: NoteExpression[K] | null } | null;
  performanceData?: NoteEvent["performanceData"] | null;
};
export type PhraseEdit = {
  op: "phrase"; path?: string[]; id: string; fromBeat: number; toBeat: number;
  allPasses?: true;
  notes: PhraseNote[];
};
const epsilon = 1e-8;

function limits(layer: PlayerInput) {
  const bpm = layer.player.score!.bpm;
  const end = Math.min(layer.player.duration, layer.sourceEnd, layer.sourceStart + layer.duration * layer.speed);
  return { low: secondsToBeats(layer.sourceStart, bpm), high: secondsToBeats(end, bpm), visibleEnd: end };
}

/** Project a selection in the displayed timeline onto the visible part of one clip. */
export function selectionRange(root: Project, address: NodeAddress, offset: number, selection: TimeRange): PhraseRange | undefined {
  const parent = nodeParent(root, address.path);
  const layer = parent.inputs.find(l => l.id === address.id);
  const score = layer?.player.score;
  if (!score || !layer || layer.reverse) return;
  const { low, high } = limits(layer);
  if (layer.loop) {
    if (high - low < .005 - epsilon) return;
    const origin = offset + layer.start;
    // All passes share one score. Never change unselected passes or split a user's track.
    if (selection.start > origin + epsilon || selection.end < origin + layer.duration - epsilon) return;
    const range = { ...address, allPasses: true as const, fromBeat: low, toBeat: high };
    try { readPhrase(root, range); } catch { return; }
    return range;
  }
  const beat = (time: number) => secondsToBeats(layer.sourceStart + (time - offset - layer.start) * layer.speed, score.bpm);
  const fromBeat = Math.max(low, beat(selection.start)), toBeat = Math.min(high, beat(selection.end));
  if (toBeat - fromBeat < .005 - epsilon) return;
  return { ...address, fromBeat, toBeat };
}

export function readPhrase(root: Project, range: PhraseRange) {
  const { path, id, fromBeat, toBeat } = range;
  let parent = root;
  for (const groupId of path) {
    const group = parent.inputs.find(layer => layer.id === groupId);
    if (!group?.player.mix) throw Error("ai.missingNode");
    if (hasTimeTransform(group) || boundControl(parent, groupId, "start")) throw Error("phraseBlock.group");
    parent = group.player.mix;
  }
  const layer = parent.inputs.find(l => l.id === id);
  const score = layer?.player.score;
  if (!score || !layer || layer.player.type !== "instrument") throw Error("ai.missingNode");
  if (boundControl(parent, id, "start")) throw Error("phraseBlock.controlled");
  if (layer.loop ? range.allPasses !== true : range.allPasses !== undefined) throw Error("phraseBlock.loop");
  if (layer.reverse) throw Error("phraseBlock.reverse");
  const { low, high, visibleEnd } = limits(layer);
  if (!Number.isFinite(fromBeat) || !Number.isFinite(toBeat) || fromBeat < 0 ||
      fromBeat < low - epsilon || toBeat > high + epsilon || toBeat - fromBeat < .005 - epsilon)
    throw Error("phraseBlock.range");
  // Notes sustained across either boundary are protected even when their attack is selected.
  const inside = (n: NoteEvent) => n.start >= fromBeat - epsilon && n.start < toBeat &&
    n.start + n.duration <= toBeat + epsilon;
  const notes = score.notes.filter(inside);
  const kept = score.notes.filter(n => !inside(n));
  return { range, parent, layer, score, notes, kept, inside, visibleEnd };
}

const expressionKeys = new Set(["touch", "curve", ...Object.keys(NOTE_EXPRESSION_SCHEMA.ranges)]);

/** Existing IDs carry patches. Never let an edit to a single gesture replace
 * the others. Null resets are specific to edits, not valid native note values. */
function updateNote(prior: NoteEvent | undefined, patch: PhraseNote): NoteEvent {
  const { expression, performanceData, ...fields } = structuredClone(patch);
  const note = { ...prior, ...fields } as NoteEvent;
  if (expression === null && prior) delete note.expression;
  else if (expression !== undefined) {
    if (!expression || typeof expression !== "object" || Array.isArray(expression)) throw Error("ai.invalidEdit");
    const merged = { ...prior?.expression, ...expression };
    for (const [key, value] of Object.entries(merged)) {
      if (prior && value === null && expressionKeys.has(key)) delete merged[key as keyof NoteExpression];
    }
    if (!isNoteExpression(merged)) throw Error("ai.invalidEdit");
    if (Object.keys(merged).length) note.expression = merged;
    else delete note.expression;
  }
  if (performanceData === null && prior) delete note.performanceData;
  else if (performanceData !== undefined) {
    if (!performanceData || typeof performanceData !== "object" || Array.isArray(performanceData)) throw Error("ai.invalidEdit");
    note.performanceData = { ...prior?.performanceData, ...performanceData };
  }
  return note;
}

function sameExpression(a?: NoteExpression, b?: NoteExpression) {
  for (const key of expressionKeys) {
    const k = key as keyof NoteExpression;
    if (JSON.stringify(a?.[k]) !== JSON.stringify(b?.[k])) return false;
  }
  return true;
}

// validateScore normalizes synth definitions in place. Use disposable region
// wrappers for checks, so previewing a take never writes to the source project.
export function scoreForValidation(score: Score): Score {
  return { ...score, instruments: score.instruments.map(instrument => ({
    ...instrument, regions: instrument.regions.map(r => r.synth ? { ...r } : r),
  })) };
}

/** Copy the changed path only, so a comparison can share all samples with its source. */
export function proposePhrase(root: Project, action: PhraseEdit) {
  const { notes, path = [], id, fromBeat, toBeat, allPasses } = action;
  const window = readPhrase(root, { path, id, fromBeat, toBeat, allPasses });
  if (!Array.isArray(notes) || notes.length + window.kept.length > MAX_SCORE_NOTES) throw Error("phraseBlock.limit");
  const original = new Map(window.notes.map(n => [n.id, n]));
  const incoming = notes.map(n => {
    if (!n || typeof n !== "object" || Array.isArray(n) ||
        Object.keys(n).some(k => !["id", "instrumentId", "midi", "start", "duration", "velocity", "articulation", "performanceData", "expression"].includes(k)))
      throw Error("ai.invalidEdit");
    const note = updateNote(original.get(n.id), n);
    if (!window.inside(note)) throw Error("phraseBlock.range");
    return note;
  });
  const byId = new Map(incoming.map(note => [note.id, note]));
  if (byId.size !== incoming.length) throw Error("ai.invalidEdit");
  // Keep original array positions when updating notes, including simultaneous events.
  const updated = window.score.notes.flatMap(note => original.has(note.id) ? (byId.get(note.id) ?? []) : note);
  const next = { ...window.score, notes: [...updated, ...incoming.filter(note => !original.has(note.id))] };
  validateScore(scoreForValidation(next), window.parent.assets);
  const regions = scoreRegions(next, window.layer.player.noiseSeed);
  for (const note of incoming) {
    const region = regions.get(note.id);
    if (!region) throw Error("aiScore.instrument");
    if ((region.fixedPitch || region.playback === "one-shot") &&
        !sameExpression(note.expression, original.get(note.id)?.expression))
      throw Error("phraseRev.hit");
  }
  // Removing a note can shift round-robin choices later in the same part.
  const previous = scoreRegions(window.score, window.layer.player.noiseSeed);
  if (window.kept.some(n => previous.get(n.id) !== regions.get(n.id))) throw Error("phraseRev.rotation");
  return updateProjectAtPath(root, path, parent => ({
    ...parent, inputs: parent.inputs.map(l => l.id === id
      ? { ...l, player: { ...l.player, score: next } } : l),
  }));
}
