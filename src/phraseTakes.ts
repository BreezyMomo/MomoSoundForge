import { assertRenderBudget } from "./engine";
import { MAX_SCORE_NOTES, scoreIssues, type NoteEvent } from "./instruments";
import { assertProjectLimits, uid, type Project } from "./model";
import { activeExpression, NOTE_EXPRESSION_SCHEMA } from "./noteExpression";
import { proposePhrase, readPhrase, scoreForValidation, type PhraseEdit, type PhraseRange } from "./phraseRevision";
import type { TimeRange } from "./playerPlayback";

export type Revision = { base: Project; range: PhraseRange; playback: TimeRange; bars: string };
export type PhraseTake = {
  name: string; project: Project; count: number;
  shortSamples?: number; clippedTails?: number;
};
type Selected = ReturnType<typeof readPhrase>;
const noteAlias = (i: number) => "n" + (i + 1);
const instrumentAlias = (i: number) => "i" + (i + 1);

/** The optional model sees only the selected events and playable keys, never sample data,
 * arbitrary performance metadata, track names, other parts or project identifiers. */
export function phraseBrief(selection: Selected, instructions: string, language: string) {
  const { notes, range, score } = selection;
  const instruments = score.instruments.map((item, index) => ({
    id: instrumentAlias(index), name: item.name,
    regions: [...new Set(item.regions.map(r => JSON.stringify([
      r.articulation, r.keyLow, r.keyHigh, r.velocityLow, r.velocityHigh,
      r.fixedPitch || r.playback === "one-shot" ? "hit" : "gate",
    ])))].map(row => JSON.parse(row)),
  }));
  const original = notes.map(({ start, midi, duration, velocity, articulation, instrumentId, expression }, index) => ({
    id: noteAlias(index), instrumentId: instrumentAlias(score.instruments.findIndex(i => i.id === instrumentId)),
    start, midi, duration, velocity, articulation, expression,
  }));
  return {
    requestId: uid(), language, instructions, count: 1, instruments,
    scoreFormat: {
      kind: "phrase", bpm: score.bpm, fromBeat: range.fromBeat, toBeat: range.toBeat, allPasses: range.allPasses, original,
      output: "One candidate {name, notes} only. No tracks or tempo. Return the complete replacement for this phrase.",
      notes: "Use absolute beats. Keep an existing note with {id} plus changed fields. Omit its entry to remove it. For a new note omit id and provide instrumentId, start, midi, duration, velocity, articulation.",
      expression: NOTE_EXPRESSION_SCHEMA,
      expressionEdit: "For existing gate notes, expression merges by field. Keep other controls by omitting them. Supply the full curve to replace it. Null resets one field or the entire expression. Never edit stored expression on hits.",
      constraints: "Stay within fromBeat and toBeat including note lengths. Minimum duration 0.005. Regions are [articulation, keyLow, keyHigh, velocityLow, velocityHigh, mode] with inclusive integer ranges. Set expression only on gate notes.",
    },
  };
}

function issues({ layer, parent, score, visibleEnd }: Selected) {
  return scoreIssues(score, parent.assets, visibleEnd, layer.player.noiseSeed);
}

// Project limits validate every score, including unedited sibling tracks.
// Keep their sample data shared even when staging several takes at once.
function validationView(project: Project): Project {
  return { ...project, inputs: project.inputs.map(layer => {
    const { player } = layer;
    if (player.score) return { ...layer, player: { ...player, score: scoreForValidation(player.score) } };
    if (player.mix) return { ...layer, player: { ...player, mix: validationView(player.mix) } };
    return layer;
  }) };
}

function stage(revision: Revision, source: Selected, name: string, notes: PhraseEdit["notes"]): PhraseTake {
  const project = proposePhrase(revision.base, { op: "phrase", ...revision.range, notes });
  assertProjectLimits(validationView(project));
  assertRenderBudget(project);
  // The chosen take may run out of recording after a pitch change or shift
  // a release past a trim. Report only new problems caused by this edit.
  const before = new Set(issues(source).map(i => JSON.stringify([i.noteId, i.key])));
  const added = issues(readPhrase(project, revision.range)).filter(i =>
    !before.has(JSON.stringify([i.noteId, i.key])));
  return {
    project, name, count: notes.length,
    shortSamples: added.filter(i => i.key === "score.noSustain").length,
    clippedTails: added.filter(i => i.key === "score.tailClipped").length,
  };
}

const invalid = (): never => { throw Error("aiScore.invalid"); };
function fields(raw: unknown, allowed: string[]) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) ||
      Object.keys(raw).some(k => !allowed.includes(k))) return invalid();
  return raw as Record<string, unknown>;
}

/** Do not interpret model output as arbitrary editor commands. Bind it to the original selection. */
export function acceptPhraseTake(revision: Revision, raw: unknown): PhraseTake {
  const { candidates } = fields(raw, ["candidates"]);
  if (!Array.isArray(candidates) || candidates.length !== 1) return invalid();
  const { name, notes } = fields(candidates[0], ["name", "notes"]);
  if (typeof name !== "string" || !name.trim() || name.length > 80 ||
      !Array.isArray(notes) || notes.length > MAX_SCORE_NOTES) return invalid();
  const original = readPhrase(revision.base, revision.range);
  const existing = new Map(original.notes.map((n, i) => [noteAlias(i), n]));
  const voices = new Map(original.score.instruments.map((inst, i) => [instrumentAlias(i), inst.id]));
  const occupied = new Set(original.score.notes.map(n => n.id));
  const replacement = notes.map((entry, i) => {
    const { id, instrumentId, ...values } = fields(entry, ["id", "instrumentId", "midi", "velocity", "start", "duration", "articulation", "expression"]);
    const prior = typeof id === "string" ? existing.get(id) : undefined;
    if (id !== undefined && !prior) return invalid();
    const instrument = typeof instrumentId === "string" ? voices.get(instrumentId)
      : instrumentId === undefined ? prior?.instrumentId : undefined;
    if (!instrument) return invalid();
    let suffix = 0, fresh = "phrase-" + i;
    while (occupied.has(fresh)) fresh = "phrase-" + i + "-" + ++suffix;
    return { ...values, instrumentId: instrument, id: prior?.id ?? fresh } as PhraseEdit["notes"][number];
  });
  const take = stage(revision, original, name.trim(), replacement);
  const signature = (list: NoteEvent[]) => JSON.stringify(list.map(n => JSON.stringify(
    [n.start, n.midi, n.duration, n.velocity, n.instrumentId, n.articulation, activeExpression(n.expression)])).sort());
  if (signature(original.notes) === signature(readPhrase(take.project, revision.range).notes)) throw Error("phraseRev.unchanged");
  return take;
}

export type LocalRevision = "sparse" | "soft" | "accent";
export function localPhraseTake(revision: Revision, kind: LocalRevision, name: string) {
  const source = readPhrase(revision.base, revision.range);
  const { notes } = source;
  // Thin by attacks so all members of a chord stay together.
  const attacks = [...new Set(notes.map(n => n.start))].sort((a, b) => a - b);
  const revised = kind === "sparse" ? notes.filter(n => attacks.indexOf(n.start) % 2 === 0)
    : notes.map(n => {
      const factor = kind === "soft" ? .72 : attacks.indexOf(n.start) % 2 === 0 ? 1.16 : .85;
      return { ...n, velocity: Math.max(1, Math.min(127, Math.round(n.velocity * factor))) };
    });
  if (notes.length === revised.length && notes.every((n, i) => n.velocity === revised[i].velocity))
    throw Error("phraseRev.unchanged");
  return stage(revision, source, name, revised);
}
