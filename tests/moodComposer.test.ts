import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../src/i18n";
import EmotionMap from "../src/studio/EmotionMap";
import type { MusicDirection } from "../src/studio/workspace";

const show = (initialDirection?: MusicDirection, initialExplore = false) =>
  renderToStaticMarkup(
    createElement(EmotionMap, {
      initialExplore,
      initialDirection,
      onCreate: async () => {},
    }),
  );
function remember(
  scene: string,
  direction?: { scene: string; moodId: string; variation: number },
  target = direction?.moodId,
) {
  vi.stubGlobal("localStorage", {
    getItem: () =>
      JSON.stringify({
        scene,
        ids: [],
        direction,
        target,
      }),
  });
}
afterEach(() => vi.unstubAllGlobals());

describe("composing from a feeling", () => {
  it("opens with the player goal, without an arbitrary mood, clips or sketches", () => {
    remember("");
    const html = show();
    expect(html).toContain(t("moodFlow.question"));
    expect(html).not.toContain('aria-pressed="true"');
    expect(html).not.toContain(t("moodFlow.create", "A"));
    expect(html).not.toContain(t("mood.title"));
    expect(html).not.toContain(".mp3");
  });

  it("suggests references for the player's feeling before showing sketches", () => {
    remember("夜里回到村庄，终于能安心休息了");
    const html = show();
    expect(html).toContain(t("moodFlow.recommend", t("moodScore.calm")));
    expect(html).toContain(t("moodFlow.find", t("moodScore.calm")));
    expect(html).toContain(t("moodFlow.skip"));
    expect(html).not.toContain(t("moodFlow.play", "A"));
    expect(html).not.toContain(".mp3");
  });

  it("keeps the mood from an older session without assuming a clip was chosen", () => {
    remember("", { scene: "", moodId: "mystery", variation: 0 }, "");
    const html = show();
    expect(html).toContain(t("moodFlow.find", t("moodScore.mystery")));
    expect(html).not.toContain(t("moodFlow.create", "A"));
  });

  it("keeps the original sketches available without reference audio", () => {
    const html = show({ scene: "村庄", moodId: "calm", variation: 0 });
    expect(html).toContain(t("moodFlow.play", "A"));
    expect(html).toContain(t("moodFlow.play", "B"));
    expect(html).toContain(t("moodFlow.create", "A"));
    expect(html).toContain(t("moodFlow.cycle", 13.33, 72));
    expect(html).not.toContain(".mp3");
  });

  it("keeps the intended mood and heard reference distinct, even on offline resume", () => {
    const html = show({
      scene: "安心",
      moodId: "calm",
      variation: 0,
      referenceId: 28,
      feeling: "Joyful, cheerful",
      profile: { arousal: 5.5, valence: 5.9 },
    });
    expect(html).toContain(t("moodScore.calm.hint"));
    expect(html).toContain(
      t("moodFlow.reference", "#0028", t("mood.label.joy")),
    );
    expect(html).toContain(
      t("moodFlow.adjusted", 72, 75, t("moodFlow.brighter")),
    );
    expect(html).not.toContain(t("mood.loading"));
  });

  it("restores a specific project's choice over the general listening brief", () => {
    remember("快乐", { scene: "快乐", moodId: "joy", variation: 0 });
    const html = show({
      scene: "探险",
      moodId: "dream",
      variation: 1,
      referenceId: 28,
      feeling: "Dreamy",
    });
    expect(html).toContain("探险");
    expect(html).toContain(
      t("moodFlow.reference", "#0028", t("mood.label.dreamy")),
    );
    expect(html).toContain(t("moodFlow.create", "B"));
    expect(html).not.toContain("快乐");
  });

  it("keeps both reference labels on a reopened sketch", () => {
    const html = show({
      scene: "神秘，不要恐怖",
      moodId: "mystery",
      variation: 0,
      referenceId: 304,
      feeling: "Eerie, mysterious",
      secondaryFeeling: "Calm, relaxing, serene",
      profile: { arousal: 4.2, valence: 6.2 },
    });
    const tags = [t("moodFlow.tag.mystery"), t("moodFlow.tag.calm")].join(
      " · ",
    );
    expect(html).toContain(t("moodFlow.reference", "#0304", tags));
    expect(html).toContain(
      t("moodFlow.adjusted", 84, 80, t("moodFlow.brighter")),
    );
  });

  it("asks for a direction if the description is unknown and rejects invalid saved choices", () => {
    remember("level 8", { scene: "level 8", moodId: "unknown", variation: 4 });
    expect(show()).toContain(t("moodFlow.noMatch"));
    expect(show()).not.toContain(t("moodFlow.create", "A"));
    remember("level 8", { scene: "level 8", moodId: "tense", variation: 1 });
    expect(show()).toContain(t("moodFlow.create", "B"));
  });

  it("keeps composition reachable before the optional map has loaded", () => {
    const html = show(undefined, true);
    expect(html).toContain(t("mood.loading"));
    expect(html).toContain(t("moodFlow.return"));
  });
});
