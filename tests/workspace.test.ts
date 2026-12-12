import { afterEach, describe, expect, it, vi } from "vitest";
import { draftSummary, type EditorDraft } from "../src/storage";
import { createSoundLayout } from "../src/workbenchLayout";
import { moodProject } from "../src/studio/moodScore";
import {
  lastEditor,
  parseMusicDirection,
  readDirection,
  rememberEditor,
  workspaceRoute,
} from "../src/studio/workspace";

const drafts: EditorDraft[] = [
  { id: "studio-editor-new", name: "Newer", updatedAt: 2 },
  { id: "studio-editor-last", name: "Last selected", updatedAt: 1 },
];
const last = drafts[1].id;
const direction = {
  scene: "Finally home",
  moodId: "calm",
  variation: 1 as const,
  referenceId: 28,
  feeling: "Calm, relaxing, serene",
};

describe("one creation workspace", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("resumes the last chosen draft, falling back to the newest on a normal visit", () => {
    expect(workspaceRoute("", [], last).key).toBeUndefined();
    expect(workspaceRoute("", drafts, last).key).toBe(last);
    expect(workspaceRoute("#editor", drafts, "current").key).toBe(drafts[0].id);
    expect(workspaceRoute("#editor/" + drafts[0].id, drafts, last).key).toBe(
      drafts[0].id,
    );
    expect(
      workspaceRoute("#editor/studio-editor-missing", drafts, last),
    ).toMatchObject({ missing: true, key: undefined });
  });

  it.each(["music", "emotion-map", "library", "works", "new"])(
    "opens %s without switching drafts",
    (tool) => {
      expect(workspaceRoute("#" + tool, drafts, last)).toMatchObject({
        key: last,
        tool,
      });
    },
  );

  it.each([true, false])(
    "keeps the starter layout separate from the editor (compact %s)",
    (compact) => {
      const model = createSoundLayout(compact, false, true);
      const start = model.layoutPreset("start");
      const found: string[] = [];
      model.visitLayout(start, (node) => {
        if (node.kind === "stack") found.push(...node.panels);
      });
      expect(found.sort()).toEqual(["editor", "library"]);
      expect(model.panelStack(start, "editor")?.active).toBe("editor");
      expect(
        model.panelStack(model.layoutPreset("default"), "inspector"),
      ).toBeTruthy();
    },
  );

  it("uses a validated direction without accepting audio URLs or unsupported labels", () => {
    expect(parseMusicDirection({ ...direction, url: "ignored" })).toEqual(
      direction,
    );
    const { scene, moodId, variation } = direction;
    for (const invalid of [
      { referenceId: -1 },
      { referenceId: 1.5 },
      { feeling: "missing" },
    ])
      expect(parseMusicDirection({ ...direction, ...invalid })).toEqual({
        scene,
        moodId,
        variation,
      });
    for (const invalid of [
      { scene: 1 },
      { scene: "x".repeat(501) },
      { moodId: "unknown" },
      { variation: 2 },
    ])
      expect(parseMusicDirection({ ...direction, ...invalid })).toBeUndefined();
  });

  it("retains only validated listener ratings attached to a known reference", () => {
    expect(
      parseMusicDirection({ ...direction, secondaryFeeling: "Dreamy" })
        ?.secondaryFeeling,
    ).toBe("Dreamy");
    expect(
      parseMusicDirection({ ...direction, secondaryFeeling: "unknown" })
        ?.secondaryFeeling,
    ).toBeUndefined();
    const profile = { arousal: 4.7, valence: 6.3 };
    expect(
      parseMusicDirection({
        ...direction,
        profile: { ...profile, src: "ignored" },
      })?.profile,
    ).toEqual(profile);
    for (const invalid of [
      { arousal: -1 },
      { valence: 10 },
      { arousal: NaN },
      { valence: "7" },
    ]) {
      expect(
        parseMusicDirection({
          ...direction,
          profile: { ...profile, ...invalid },
        })?.profile,
      ).toBeUndefined();
    }
    expect(
      parseMusicDirection({ ...direction, referenceId: undefined, profile })
        ?.profile,
    ).toBeUndefined();
  });

  it("keeps prompts with local drafts only and does not depend on storage permissions", () => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => data.get(k),
      setItem: (k: string, v: string) => data.set(k, v),
    });
    rememberEditor(last, direction);
    rememberEditor(drafts[0].id);
    expect(lastEditor()).toBe(drafts[0].id);
    expect(readDirection(drafts[0].id)).toBeUndefined();
    expect(readDirection(last)).toEqual(direction);
    const score = moodProject(direction.moodId, direction.variation);
    expect(draftSummary(score)).toEqual({
      count: 3,
      duration: score.duration,
      music: true,
      loop: score.duration,
    });
    expect(JSON.stringify(score)).not.toContain(direction.scene);
    vi.stubGlobal("localStorage", undefined);
    expect(() => rememberEditor(last, direction)).not.toThrow();
    expect(lastEditor()).toBeNull();
    expect(readDirection(last)).toBeUndefined();
  });
});
