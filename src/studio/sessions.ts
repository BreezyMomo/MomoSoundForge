import { uid } from "../model";
import { defaultCrate, type Crate } from "./crate";

export type CrateWork = {
  id: string;
  name: string;
  current: Crate;
  original: Crate;
  batch: number;
};
const key = "soundforge.crate-works.v1";
export function newWork(
  name: string,
  current: Crate = defaultCrate,
): CrateWork {
  return { id: uid(), name, current, original: current, batch: 0 };
}
function valid(c: Crate | undefined) {
  const seed = (n: number) => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
  return (
    c &&
    ["wood", "stone", "earth"].includes(c.ground) &&
    typeof c.filled === "boolean" &&
    typeof c.locked === "boolean" &&
    Number.isInteger(c.force) &&
    c.force >= 0 &&
    c.force <= 100 &&
    seed(c.bodySeed) &&
    seed(c.partsSeed) &&
    c.levels &&
    Object.keys(defaultCrate.levels).every((key) => {
      const v = c.levels[key as keyof Crate["levels"]];
      return Number.isFinite(v) && v >= 0 && v <= 1.5;
    })
  );
}
export function recentWorks(): CrateWork[] {
  const raw = localStorage.getItem(key);
  if (!raw || raw.length > 1_000_000) return [];
  const list: unknown = JSON.parse(raw);
  return Array.isArray(list)
    ? list
        .filter(
          (w: CrateWork) =>
            w &&
            typeof w.id === "string" &&
            w.id.length <= 120 &&
            typeof w.name === "string" &&
            w.name.length > 0 &&
            w.name.length <= 120 &&
            valid(w.current) &&
            valid(w.original) &&
            Number.isSafeInteger(w.batch) &&
            w.batch >= 0,
        )
        .slice(0, 100)
    : [];
}
export function remember(work: CrateWork) {
  const list = recentWorks(),
    index = list.findIndex((w) => w.id === work.id);
  if (index >= 0) list.splice(index, 1);
  if (list.length >= 100) throw Error("error.budget");
  localStorage.setItem(key, JSON.stringify([work, ...list]));
}

export type EditorWork = { id: string; name: string };
const editorIndex = "soundforge.studio-editor-index.v1";
export function editorWorks(): EditorWork[] {
  const list: unknown = JSON.parse(localStorage.getItem(editorIndex) ?? "[]");
  return Array.isArray(list)
    ? list
        .filter(
          (w) =>
            w &&
            typeof w.id === "string" &&
            /^studio-editor-[\w-]{1,70}$/.test(w.id) &&
            typeof w.name === "string" &&
            w.name.length > 0 &&
            w.name.length <= 120,
        )
        .slice(0, 100)
    : [];
}
export function rememberEditor(work: EditorWork) {
  const list = editorWorks().filter((w) => w.id !== work.id);
  if (list.length >= 100) throw Error("error.budget");
  localStorage.setItem(editorIndex, JSON.stringify([work, ...list]));
}
