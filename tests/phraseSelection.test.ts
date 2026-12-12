import { describe, expect, it } from "vitest";
import { emptyScore, MAX_SCORE_NOTES, MAX_TOTAL_NOTES, type NoteEvent } from "../src/instruments";
import { makeLayer, makeProject, parseProject, projectDocument, type Project } from "../src/model";
import { phraseBlocks } from "../src/phraseBlocks";
import {
  placeSelection, selectPhrases, shiftSelection, singlePhrase, type PhraseRow,
} from "../src/phraseSelection";

const note = (id: string, start: number): NoteEvent => ({
  id, start, duration: 0.5, instrumentId: "winds", midi: 64, velocity: 77, articulation: "normal",
});
const lead = (bar: number) => ({ key: "lead", bar });
const bass = (bar: number) => ({ key: "bass", bar });
const items = [lead(0), lead(4), bass(2)];

function arrangement(blockBass = false) {
  // Two-bar slots. The bass enters in slot two and uses a different source tempo.
  const root = {
    ...makeProject("Arrangement"), duration: 12, bpm: 120,
    inputs: [
      makeLayer({ id: "lead", type: "instrument", duration: 12,
        score: { ...emptyScore(), notes: [note("first", 1), note("last", 17.25)] } }),
      makeLayer({ id: "bass", type: "instrument", start: 4, duration: 8,
        score: { ...emptyScore(), bpm: 90, notes: blockBass
          ? [note("low", 1.5), note("occupied", 7)] : [note("low", 1.5)] } }),
      makeLayer({ id: "drums", type: "instrument", duration: 12,
        score: { ...emptyScore(), notes: [note("hit", 8)] } }),
    ],
  };
  const rows = new Map<string, PhraseRow>();
  for (const { id } of root.inputs) {
    const track = { project: root, address: { path: [], id }, offset: 0, bpm: root.bpm };
    rows.set(id, { track, blocks: phraseBlocks(track) });
  }
  return { root, rows };
}
const notes = (project: Project) => project.inputs.map(layer => layer.player.score!.notes);

describe("arrangement selection", () => {
  it("uses Ctrl to add another track and Shift to span only sounding cells on the anchored track", () => {
    const { rows } = arrangement();
    const row = rows.get("lead")!;
    const initial = singlePhrase(bass(2));
    const added = selectPhrases(initial, lead(4), row, true, false);
    const range = selectPhrases(added, lead(0), row, false, true)!;
    expect(range).toEqual({ owner: "lead", anchor: lead(4), items: [bass(2), lead(0), lead(4)] });
    expect(shiftSelection(range, 2)).toEqual({
      owner: "lead", anchor: lead(6), items: [bass(4), lead(2), lead(6)],
    });
    expect(selectPhrases(range, lead(4), row, false, true)?.items).toEqual([bass(2), lead(4)]);
    expect(selectPhrases(range, lead(4), row, true, true)?.items).toEqual(range.items);
    expect(selectPhrases(initial, lead(4), row, false, true)).toEqual(singlePhrase(lead(4)));
  });

  it("toggles only the matching track and bar, clearing the selection on the last removal", () => {
    const { rows } = arrangement();
    const row = rows.get("drums")!, hit = { key: "drums", bar: 2 };
    const both = selectPhrases(singlePhrase(bass(2)), hit, row, true, false);
    expect(both?.items).toEqual([bass(2), hit]);
    const remaining = selectPhrases(both, hit, row, true, false);
    expect(remaining?.items).toEqual([bass(2)]);
    expect(remaining?.anchor).toEqual(bass(2));
    expect(selectPhrases(remaining, bass(2), rows.get("bass")!, true, false)).toBeUndefined();
  });
});

describe("cross-track placement", () => {
  it("checks the combined copy budget across tracks in both preview and commit", () => {
    const { root, rows } = arrangement();
    const room = MAX_TOTAL_NOTES - 2 - notes(root).flat().length;
    for (let i = 0; i < room; i += MAX_SCORE_NOTES) {
      const length = Math.min(MAX_SCORE_NOTES, room - i);
      root.inputs.push(makeLayer({ id: "pad" + i, type: "instrument", duration: 12,
        score: { ...emptyScore(), notes: Array.from({ length }, (_, j) => note("n" + (i + j), j / 16)) } }));
    }
    for (const commit of [false, true]) {
      expect(placeSelection(root, rows, [lead(0), bass(2)], 2, "copy", commit).issue).toBeNull();
      expect(placeSelection(root, rows, items, 2, "copy", commit)).toEqual({ issue: "phraseBlock.limit" });
      expect(placeSelection(root, rows, items, 2, "move", commit).issue).toBeNull();
      expect(notes(root).flat()).toHaveLength(MAX_TOTAL_NOTES - 2);
    }
  });

  it.each(["move", "copy"] as const)("rejects the entire %s when only the second track conflicts", mode => {
    const { root, rows } = arrangement(true);
    const before = structuredClone(root);
    expect(placeSelection(root, rows, items.slice(0, 2), 2, mode, false).issue).toBeNull();
    for (const commit of [false, true]) {
      expect(placeSelection(root, rows, items, 2, mode, commit)).toEqual({ issue: "phraseBlock.occupied" });
      expect(root).toEqual(before);
    }
  });

  it("previews without editing and commits all moves in one snapshot with the same bar displacement", () => {
    const { root, rows } = arrangement();
    const before = structuredClone(root);
    const preview = placeSelection(root, rows, items, 2, "move", false);
    if (preview.issue) throw Error(preview.issue);
    expect(preview.next).toBe(root);
    const result = placeSelection(root, rows, items, 2, "move", true);
    if (result.issue) throw Error(result.issue);
    expect(result.next.duration).toBe(16);
    expect(notes(result.next)).toEqual([
      [note("first", 9), note("last", 25.25)], [note("low", 7.5)], [note("hit", 8)],
    ]);
    expect(result.next.inputs[2]).toBe(root.inputs[2]);
    expect(root).toEqual(before);
    expect(placeSelection(result.next, rows, items, 2, "move", true)).toEqual({ issue: "phraseBlock.range" });
  });

  it("copies a staggered selection after the end, preserving gaps and fresh note IDs on reopen", () => {
    const { root, rows } = arrangement();
    const result = placeSelection(root, rows, items, 6, "copy", true);
    if (result.issue) throw Error(result.issue);
    const reopened = parseProject(JSON.parse(JSON.stringify(projectDocument(result.next))));
    expect(reopened.duration).toBe(24);
    expect(notes(reopened)).toEqual(notes(result.next));
    expect(notes(reopened).map(row => row.map(n => n.start))).toEqual([
      [1, 17.25, 25, 41.25], [1.5, 19.5], [8],
    ]);
    expect(new Set(notes(reopened).flat().map(n => n.id)).size).toBe(7);
    expect(notes(root).map(row => row.length)).toEqual([2, 1, 1]);
    expect(root.duration).toBe(12);
  });
});
