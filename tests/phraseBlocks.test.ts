import { describe, expect, it } from "vitest";
import { DEFAULT_EFFECTS } from "../src/effectTypes";
import { emptyScore, MAX_SCORE_NOTES, type NoteEvent } from "../src/instruments";
import { makeComposition, makeLayer, makeProject, parseProject, projectDocument, type PlayerInput } from "../src/model";
import { phraseBlocks, planEmptyPhrase, planPhraseBlock, planPhraseBlocks, type PhraseTrack } from "../src/phraseBlocks";
import { createStarterVoice, padNote } from "../src/phraseEditing";
import { scoreTimeAtBeat } from "../src/noteEditing";

const note = (id: string, start: number, duration = 0.5, instrumentId = "winds"): NoteEvent => ({
  id, start, duration, instrumentId, midi: 64, velocity: 77, articulation: "normal",
  performanceData: { gesture: [0.2, 0.7] },
});
const clip = (notes: NoteEvent[], duration = 8) =>
  makeLayer({ type: "instrument", id: "track", duration, score: { ...emptyScore(), notes } });
const track = (layer: PlayerInput, duration = 12): PhraseTrack => ({
  project: { ...makeProject("Arrangement"), duration, bpm: 120, inputs: [layer] },
  address: { path: [], id: layer.id }, offset: 0, bpm: 120,
});
const edit = (row: PhraseTrack, from: number, to: number, mode: "move" | "copy" = "copy") => {
  const plan = planPhraseBlock(row, from, to, mode);
  if (plan.issue) throw Error(plan.issue);
  return plan.apply();
};

describe("phrase selection edits", () => {
  it("moves overlapping slots together and treats each selected bar once", () => {
    const layer = clip([note("one", 1), note("two", 9.25), note("outside", 25)], 16);
    const row = track(layer, 16);
    const plan = planPhraseBlocks(row, [2, 0, 2], 2, "move");
    if (plan.issue) throw Error(plan.issue);
    const moved = plan.apply().inputs[0].player.score!.notes;
    expect(moved.map(n => [n.id, n.start])).toEqual([["one", 9], ["two", 17.25], ["outside", 25]]);
    expect(moved[2]).toBe(layer.player.score!.notes[2]);
    expect(planPhraseBlocks(row, [0, 2], 2, "copy").issue).toBe("phraseBlock.occupied");
    expect(planPhraseBlocks(row, [0, 2], 4, "move").issue).toBe("phraseBlock.occupied");
    expect(layer.player.score!.notes.map(n => n.start)).toEqual([1, 9.25, 25]);
  });

  it("copies nonadjacent phrases around an occupied gap but rejects a sustain crossing the destination", () => {
    const layer = clip([note("a", 1), note("b", 17), note("gap", 33)], 24);
    const row = track(layer, 24);
    const plan = planPhraseBlocks(row, [4, 0], 6, "copy");
    if (plan.issue) throw Error(plan.issue);
    const copied = plan.apply().inputs[0].player.score!.notes;
    expect(copied.map(n => n.start)).toEqual([1, 17, 33, 25, 41]);
    expect(new Set(copied.map(n => n.id)).size).toBe(5);
    expect(copied[3].performanceData).not.toBe(copied[0].performanceData);
    expect(copied[2]).toBe(layer.player.score!.notes[2]);
    layer.player.score!.notes[2] = note("held", 39, 2);
    expect(planPhraseBlocks(row, [0, 4], 6, "copy").issue).toBe("phraseBlock.occupied");
  });

  it("can append multiple slots and shift a later track by the same distance beyond the old ruler", () => {
    const row = track(clip([note("a", 1), note("b", 9)], 8), 8);
    const plan = planPhraseBlocks(row, [0, 2], 4, "copy");
    if (plan.issue) throw Error(plan.issue);
    const after = plan.apply();
    expect(after.duration).toBe(16);
    expect(after.inputs[0].duration).toBe(16);
    expect(phraseBlocks({ ...row, project: after }).map(b => b.noteCount)).toEqual([1, 1, 1, 1]);
    const late = track({ ...clip([note("late", 1)], 4), start: 4 }, 8);
    const delayed = planPhraseBlocks(late, [2], 6, "move");
    if (delayed.issue) throw Error(delayed.issue);
    expect(delayed.apply().duration).toBe(16);
    expect(delayed.apply().inputs[0].player.score!.notes[0]).toMatchObject({ id: "late", start: 17 });
  });

  it("refuses invalid or empty positions and checks limits across the entire edit", () => {
    const row = track(clip([note("a", 0), note("b", 8)]));
    for (const to of [-2, 1, 2.5, 8, Infinity, NaN])
      expect(planPhraseBlocks(row, [0, 2], to, "copy").issue).toBe("phraseBlock.range");
    expect(planPhraseBlocks(row, [-2, 0], 2, "copy").issue).toBe("phraseBlock.range");
    expect(planPhraseBlocks(row, [], 2, "copy").issue).toBe("phraseBlock.empty");
    expect(planPhraseBlocks(row, [0, 4], 2, "copy").issue).toBe("phraseBlock.empty");
    expect(planPhraseBlocks(row, [2, 0], 0, "move").issue).toBe("phraseBlock.same");
    expect(planPhraseBlocks({ ...row, duration: 4096 }, [0, 2], 2046, "move").issue).toBe("phraseBlock.range");
    const full = track(clip(Array.from({ length: MAX_SCORE_NOTES - 1 }, (_, i) => note("n" + i, i ? 8 : 0))));
    expect(planPhraseBlocks(full, [0, 2], 4, "copy").issue).toBe("phraseBlock.limit");
  });

  it("rejects the whole move when only the last destination would breach the right crop", () => {
    const trimmed = { ...clip([note("a", 1), note("b", 9)], 16), duration: 12, sourceEnd: 12 };
    const row = track(trimmed);
    expect(planPhraseBlocks(row, [0, 2], 4, "move").issue).toBe("phraseBlock.trimmed");
    expect(trimmed.player.score!.notes.map(n => n.start)).toEqual([1, 9]);
  });

  it("supports one shared displacement across tracks, including a later row beyond the old last slot", () => {
    const first = track(clip([note("a", 1)], 8), 8);
    first.project.inputs.push({ ...clip([note("b", 1)], 4), start: 4, id: "late" });
    const early = planPhraseBlocks(first, [0], 4, "copy");
    if (early.issue) throw Error(early.issue);
    const next = early.apply();
    const late = planPhraseBlocks({
      ...first, project: next, duration: 8, address: { path: [], id: "late" },
    }, [2], 6, "copy");
    if (late.issue) throw Error(late.issue);
    const result = late.apply();
    expect(result.inputs.map(l => l.player.score!.notes.map(n => scoreTimeAtBeat(l, n.start))))
      .toEqual([[0.5, 8.5], [4.5, 12.5]]);
    expect(result.duration).toBe(16);
    expect(first.project.inputs.map(l => l.player.score!.notes.length)).toEqual([1, 1]);
  });
});

describe("first note in an empty arrangement slot", () => {
  const late = () => track({ ...clip([note("bell", 0.046)], 11.34), start: 16 }, 35);

  it("opens before a late entrance and commits leading silence only together with an actual new note", () => {
    const row = late();
    const draft = planEmptyPhrase(row, 2);
    if (draft.issue) throw Error(draft.issue);
    expect(draft.base).toBe(row.project);
    expect(draft.parent.inputs[0]).toBe(draft.layer);
    expect(scoreTimeAtBeat(draft.layer, draft.beat)).toBe(4);
    const shown = draft.layer.player.score!.notes;
    expect(scoreTimeAtBeat(draft.layer, shown[0].start)).toBeCloseTo(16.023);
    expect(draft.apply(shown, 16)).toBe(row.project);
    const after = draft.apply([...shown, note("new", draft.beat + 1)], 8);
    const layer = after.inputs[0];
    expect(layer.start).toBe(4);
    expect(layer.player.score!.notes.map(n => scoreTimeAtBeat(layer, n.start))).toEqual([16.023, 4.5]);
    expect(row.project.inputs[0].start).toBe(16);
    expect(row.project.inputs[0].player.score!.notes[0].start).toBe(0.046);
  });

  it("discards provisional padding when the first change only edits or removes an existing note", () => {
    const row = late();
    const draft = planEmptyPhrase(row, 0);
    if (draft.issue) throw Error(draft.issue);
    const original = row.project.inputs[0];
    const modified = draft.apply([{ ...draft.layer.player.score!.notes[0], velocity: 99 }], 34);
    expect(modified.inputs[0]).toMatchObject({ start: 16, duration: 11.34 });
    expect(modified.inputs[0].player.score!.notes[0]).toEqual({ ...original.player.score!.notes[0], velocity: 99 });
    const removed = draft.apply([], 0);
    expect(removed.inputs[0]).toMatchObject({ start: 16, duration: 11.34 });
    expect(removed.inputs[0].player.score!.notes).toEqual([]);
  });

  it("opens after the end of the source at the requested beat, keeping the final partial slot bounded", () => {
    const row = late();
    const draft = planEmptyPhrase(row, 16);
    if (draft.issue) throw Error(draft.issue);
    expect(draft.beat).toBe(32);
    expect(scoreTimeAtBeat(draft.layer, draft.beat)).toBe(32);
    const after = draft.apply([...draft.layer.player.score!.notes, note("end", 32.5)], 40);
    expect(after.inputs[0]).toMatchObject({ start: 16, duration: 19, sourceEnd: 19 });
    expect(after.duration).toBe(35);
    expect(phraseBlocks({ ...row, project: after }).at(-1)?.notes[0].start).toBe(32.25);
    expect(row.project.inputs[0].duration).toBe(11.34);
  });

  it("handles an ordinary gap, preserving speed and the cropped source origin", () => {
    const layer = { ...clip([note("a", 6)], 24), sourceStart: 2, speed: 2, duration: 11 };
    const row = track(layer);
    const draft = planEmptyPhrase(row, 2);
    if (draft.issue) throw Error(draft.issue);
    expect(draft.beat).toBe(20);
    const after = draft.apply([...draft.layer.player.score!.notes, note("added", draft.beat)], 24);
    expect(after.inputs[0]).toMatchObject({ speed: 2, sourceStart: 2, start: 0, duration: 11 });
    expect(phraseBlocks({ ...row, project: after })[1].notes[0].start).toBe(4);
    expect(planEmptyPhrase(row, 0).issue).toBe("phraseBlock.occupied");
    expect(planEmptyPhrase(track({ ...layer, loop: true }), 2).issue).toBe("phraseBlock.loop");
    expect(planEmptyPhrase(track({ ...layer, start: 8 }, 19), 0).issue).toBe("phraseBlock.trimmed");
  });
});

describe("phrase blocks on the arrangement ruler", () => {
  it("uses global bar indices, including partial blocks, late entries, exact boundaries and empty slots", () => {
    const row = track({ ...clip([note("late", 0.75), note("first", 0), note("boundary", 2)]), start: 3 }, 11);
    const blocks = phraseBlocks(row);
    expect(blocks.map(b => [b.barIndex, b.start, b.end, b.noteCount])).toEqual([
      [0, 0, 4, 2], [2, 4, 8, 1], [4, 8, 11, 0],
    ]);
    expect(blocks[0].beat).toBe(0);
    expect(blocks[1].beat).toBe(2);
    expect(blocks[1].notes).toEqual([{ start: 4, end: 4.25, midi: 64 }]);
    expect(phraseBlocks({ ...row, bars: 1 }).map(b => b.noteCount)).toEqual([0, 2, 1, 0, 0, 0]);
    expect(phraseBlocks({ ...row, bars: 4 }).map(b => b.noteCount)).toEqual([3, 0]);
    expect(phraseBlocks({ ...row, duration: 4100 })).toEqual([]);
  });

  it("moves every part once, keeping note IDs and the timing of unselected events", () => {
    const notes = [note("a", 1), note("b", 3.25, 1, "bells"), note("c", 16)];
    const row = track(clip(notes, 12));
    const updated = edit(row, 0, 2, "move");
    expect(updated.inputs[0].player.score!.notes).toEqual([
      { ...notes[0], start: 9 }, { ...notes[1], start: 11.25 }, notes[2],
    ]);
    expect(notes.map(n => n.start)).toEqual([1, 3.25, 16]);
    expect(phraseBlocks({ ...row, project: updated }).map(b => b.noteCount)).toEqual([0, 2, 1]);
    expect(parseProject(projectDocument(updated)).inputs[0].player.score!.notes).toEqual(updated.inputs[0].player.score!.notes);
  });

  it("copies a late entry across different BPMs, retaining speed and left crop, and extends the last slot", () => {
    const layer = { ...clip([note("hidden", 0), note("a", 6)], 7), start: 1, sourceStart: 1, speed: 2, duration: 3 };
    layer.player.score!.bpm = 90;
    const row = track(layer, 4);
    expect(phraseBlocks(row)[0].notes[0].start).toBe(2.5);
    const after = edit(row, 0, 2), next = after.inputs[0];
    expect(after.duration).toBe(8);
    expect(next).toMatchObject({ start: 1, duration: 7, speed: 2, sourceStart: 1, sourceEnd: 15 });
    const [hidden, original, copy] = next.player.score!.notes;
    expect(hidden).toBe(layer.player.score!.notes[0]);
    expect(copy).toEqual({ ...original, id: expect.any(String), start: 18 });
    expect(copy.id).not.toBe(original.id);
    expect(copy.performanceData).not.toBe(original.performanceData);
    expect(scoreTimeAtBeat(next, copy.start)).toBe(6.5);
    expect(row.project.duration).toBe(4);
  });

  it("can fill space before a late instrument entrance without shifting existing notes in time", () => {
    const layer = { ...clip([note("a", 2), note("b", 10)]), start: 6 };
    const row = track(layer, 14);
    const updated = edit(row, 2, 0).inputs[0];
    expect(updated.start).toBe(0);
    expect(updated.player.score!.notes.map(n => scoreTimeAtBeat(updated, n.start))).toEqual([7, 11, 3]);
    expect(updated.duration).toBe(14);
    expect(phraseBlocks({ ...row, project: edit(row, 2, 0, "move") }).map(b => b.noteCount)).toEqual([1, 0, 1, 0]);
  });

  it("preserves long releases and does not change an authored project loop", () => {
    const { instrument } = createStarterVoice("drum");
    const layer = clip([padNote(instrument, 60, 7)], 8);
    layer.player.score!.instruments = [instrument];
    const row = track(layer, 8);
    row.project.loopRegion = { start: 0, end: 8, crossfade: 0.2 };
    const updated = edit(row, 0, 2);
    expect(updated.duration).toBe(12);
    expect(updated.loopRegion).toBe(row.project.loopRegion);
    expect(updated.inputs[0].player.score!.notes.map(n => n.duration)).toEqual([1, 1]);
  });

  it("blocks occupied destinations across parts, sustained notes and the per-score note limit", () => {
    const occupied = track(clip([note("a", 1), note("b", 8, 1, "bells")]));
    for (const mode of ["copy", "move"] as const)
      expect(planPhraseBlock(occupied, 0, 2, mode).issue).toBe("phraseBlock.occupied");
    const crossing = track(clip([note("held", 7, 2)], 8));
    expect(planPhraseBlock(crossing, 0, 2, "copy").issue).toBe("phraseBlock.occupied");
    expect(edit(crossing, 0, 2, "move").inputs[0].player.score!.notes[0]).toMatchObject({ start: 15, duration: 2 });
    const full = track(clip(Array.from({ length: MAX_SCORE_NOTES }, (_, i) => note("n" + i, 0))));
    expect(planPhraseBlock(full, 0, 2, "copy").issue).toBe("phraseBlock.limit");
    expect(planPhraseBlock(full, 0, 2, "move").issue).toBeNull();
  });

  it("keeps clipped notes visible but never unmasks them or changes trimmed playback edges", () => {
    const clipped = { ...clip([note("cross", 1.5, 1), note("hidden", 20)], 12), sourceStart: 1, sourceEnd: 9, duration: 8 };
    const row = track(clipped);
    expect(phraseBlocks(row)[0]).toMatchObject({ noteCount: 1, issue: "phraseBlock.trimmed", beat: 2 });
    expect(planPhraseBlock(row, 0, 2, "move").issue).toBe("phraseBlock.trimmed");
    const inside = track({ ...clipped, player: clip([note("a", 2.5)], 12).player });
    expect(edit(inside, 0, 2).inputs[0]).toMatchObject({ sourceStart: 1, sourceEnd: 9, duration: 8 });
    expect(planPhraseBlock(inside, 0, 4, "copy").issue).toBe("phraseBlock.trimmed");
    expect(planPhraseBlock(track(clip([note("a", 0)], 12), 4), 0, 2, "copy").issue).toBe("phraseBlock.trimmed");
    expect(planPhraseBlock(track(clip([note("a", 1), note("hidden", 9)], 4)), 0, 2, "move").issue).not.toBeNull();
  });

  it("projects repeated and reversed clips in place and exposes a specific read-only reason", () => {
    const base = clip([note("a", 1, 1)], 4);
    const loop = track({ ...base, loop: true, duration: 12 });
    expect(phraseBlocks(loop).map(b => b.notes[0].start)).toEqual([0.5, 4.5, 8.5]);
    expect(planPhraseBlock(loop, 0, 2, "move").issue).toBe("phraseBlock.loop");
    const reversed = track({ ...base, reverse: true });
    expect(phraseBlocks(reversed)[0].notes[0]).toEqual({ start: 3, end: 3.5, midi: 64 });
    expect(planPhraseBlock(reversed, 0, 2, "copy").issue).toBe("phraseBlock.reverse");
    const dense = track({ ...clip([note("hit", 0, 0.01)], 0.01), loop: true, duration: 400 }, 400);
    expect(phraseBlocks(dense).reduce((n, b) => n + b.noteCount, 0)).toBeLessThanOrEqual(1024);
  });

  it("never treats an effect tail as playable score time", () => {
    const layer = makeLayer({
      type: "instrument", id: "fx", duration: 4,
      effects: { ...DEFAULT_EFFECTS, delayWet: 0.5, delayTime: 1, delayFeedback: 0 },
      score: { ...emptyScore(), notes: [note("held", 7.5, 1), note("hidden", 8.25)] },
    });
    expect(layer.sourceEnd).toBe(5);
    const row = track(layer);
    const blocks = phraseBlocks(row);
    expect(blocks[0]).toMatchObject({ issue: "phraseBlock.trimmed", notes: [{ start: 3.75, end: 4 }] });
    expect(blocks[1].noteCount).toBe(0);
    expect(planPhraseBlock(row, 2, 4, "move").issue).toBe("phraseBlock.empty");
  });

  it("honours the outer work trim in both the arrangement and local group timelines", () => {
    const voice = clip([note("a", 1)], 4);
    const group = makeComposition({ ...makeProject("Long group"), inputs: [voice], duration: 12 }, { id: "g", start: 4 });
    const row = { ...track(group, 12), offset: 4, address: { path: ["g"], id: voice.id } };
    const local = { ...row, offset: 0, viewPath: ["g"] };
    expect(edit(row, 2, 4).duration).toBe(12);
    expect(edit(local, 0, 2).duration).toBe(12);
    for (const mode of ["move", "copy"] as const) {
      expect(planPhraseBlock(row, 2, 6, mode).issue).toBe("phraseBlock.trimmed");
      expect(planPhraseBlock(local, 0, 4, mode).issue).toBe("phraseBlock.trimmed");
    }
    expect(group.player.mix!.inputs[0].duration).toBe(4);
  });

  it("extends plain nested arrangements without editing other tracks and protects transformed ancestors", () => {
    const voice = clip([note("a", 1)], 4);
    const group = makeComposition({ ...makeProject("Group"), inputs: [voice], duration: 4 }, { id: "g", start: 4 });
    const row = { ...track(group, 8), offset: 4, address: { path: ["g"], id: voice.id } };
    const other = makeLayer();
    row.project.inputs.push(other);
    expect(phraseBlocks(row)[1].notes[0].start).toBe(4.5);
    expect(planPhraseBlock(row, 2, 0, "copy").issue).toBe("phraseBlock.before");
    const updated = edit(row, 2, 4);
    expect(updated.inputs[1]).toBe(other);
    expect(updated.duration).toBe(12);
    expect(updated.inputs[0].player.mix!.duration).toBe(8);
    group.speed = 2;
    group.duration = 2;
    const local = { ...row, offset: 0, viewPath: ["g"] };
    expect(phraseBlocks(local)[0].notes[0].start).toBe(0.5);
    expect(planPhraseBlock(local, 0, 2, "copy").issue).toBe("phraseBlock.group");
  });
});
