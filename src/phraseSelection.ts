import type { Project } from "./model";
import { MAX_TOTAL_NOTES } from "./instruments";
import {
  noteCount, planPhraseBlocks, type PhraseBlock, type PhraseBlockIssue, type PhraseTrack,
} from "./phraseBlocks";

export type PhraseRow = { track: PhraseTrack; blocks: PhraseBlock[] };
export type PhraseCell = { key: string; bar: number };
export type Placement = "move" | "copy";
export type PhraseSelection = {
  owner: string;
  anchor: PhraseCell;
  items: PhraseCell[];
  placing?: Placement;
};
type Rows = ReadonlyMap<string, PhraseRow>;
export const sameCell = (a: PhraseCell, b: PhraseCell) => a.key === b.key && a.bar === b.bar;
export const singlePhrase = (cell: PhraseCell): PhraseSelection =>
  ({ owner: cell.key, anchor: cell, items: [cell] });

/** Shift selects the sounding blocks in a range. Empty bars keep their spacing. */
export function selectPhrases(
  selection: PhraseSelection | undefined, cell: PhraseCell, row: PhraseRow, toggle: boolean, range: boolean,
): PhraseSelection | undefined {
  if (!selection || (!range && !toggle)) return singlePhrase(cell);
  if (range && selection.anchor.key === cell.key) {
    const low = Math.min(selection.anchor.bar, cell.bar), high = Math.max(selection.anchor.bar, cell.bar);
    const items = selection.items.filter(item => item.key !== cell.key || (toggle && (item.bar < low || item.bar > high)));
    for (const { barIndex: bar, noteCount } of row.blocks)
      if (bar >= low && bar <= high && noteCount) items.push({ key: cell.key, bar });
    return { owner: cell.key, anchor: selection.anchor, items };
  }
  if (!toggle) return singlePhrase(cell);
  const items = selection.items.filter(item => !sameCell(item, cell));
  if (items.length === selection.items.length) items.push(cell);
  if (!items.length) return;
  return { owner: cell.key, anchor: items[items.length - 1], items };
}

export function shiftSelection(selection: PhraseSelection, delta: number): PhraseSelection {
  const shift = (cell: PhraseCell) => ({ ...cell, bar: cell.bar + delta });
  return { owner: selection.owner, anchor: shift(selection.anchor), items: selection.items.map(shift) };
}

/** Preflight without allocating note IDs. When committing, re-evaluate every
 * lane against the accumulated project, then publish all or none as one edit. */
export function placeSelection(
  root: Project, rows: Rows, items: PhraseCell[], delta: number, mode: Placement, commit: boolean,
): { issue: PhraseBlockIssue } | { issue: null; next: Project } {
  const byTrack = new Map<string, number[]>();
  for (const { key, bar } of items) {
    const indexes = byTrack.get(key) ?? [];
    indexes.push(bar);
    byTrack.set(key, indexes);
  }
  if (!byTrack.size) return { issue: "phraseBlock.empty" };
  if (byTrack.size > 1 && mode === "copy") {
    const added = items.reduce((sum, cell) => {
      const row = rows.get(cell.key);
      return sum + (row?.blocks[cell.bar / (row.track.bars ?? 2)]?.noteCount ?? 0);
    }, 0);
    if (noteCount(root) + added > MAX_TOTAL_NOTES) return { issue: "phraseBlock.limit" };
  }
  let next = root;
  for (const [key, indexes] of byTrack) {
    const row = rows.get(key);
    if (!row || row.track.project !== root) return { issue: "phraseBlock.range" };
    const plan = planPhraseBlocks({ ...row.track, project: next }, indexes, Math.min(...indexes) + delta, mode);
    if (plan.issue) return { issue: plan.issue };
    if (commit) next = plan.apply();
  }
  return { issue: null, next };
}
