import { describe, expect, it } from "vitest";
import {
  recommend,
  sceneFeelings,
  similarClips,
  type ReferenceClip,
} from "../src/studio/referenceClips";

const calm = "Calm, relaxing, serene",
  pride = "Proud, strong",
  fear = "Scary, fearful";
const point = { x: 113, y: 10, color: "#888888", letter: "E" };
function clip(
  id: number,
  source: string,
  ratings: Record<string, number>,
): ReferenceClip {
  return {
    id,
    source,
    ratings,
    affect: Array(11).fill(5),
    views: { all: point, usa: point, china: point },
  };
}
describe("reference selection", () => {
  it("keeps emotional transitions in order and excludes unwanted feelings", () => {
    const result = sceneFeelings("先松一口气，再有一点自豪，但不恐怖");
    expect(result.wanted).toEqual([calm, pride]);
    expect([...result.excluded]).toEqual([fear]);
    expect(sceneFeelings("dreamy, not too scary").wanted).toEqual(["Dreamy"]);
  });
  it("matches game descriptions and respects Chinese phrases and English word boundaries", () => {
    const scene = sceneFeelings("不想让玩家感到太紧张，想要轻快流畅的配乐");
    expect(scene.wanted).toEqual(["Joyful, cheerful"]);
    expect([...scene.excluded]).toEqual(["Anxious, tense"]);
    expect(sceneFeelings("A piano battle, not too spooky").wanted).toEqual(["Energizing, pump-up"]);
    expect(sceneFeelings("winter scenery").wanted).toEqual([]);
  });
  it("uses different recordings for different directions and downweights excluded ratings", () => {
    const tracks = [
      clip(1, "a", { [calm]: 90, [pride]: 90, [fear]: 70 }),
      clip(2, "b", { [calm]: 80 }),
      clip(3, "b", { [pride]: 82 }),
      clip(4, "c", { [pride]: 73 }),
    ];
    expect(
      recommend(tracks, [calm, pride], new Set([fear]), 0).map(
        (x) => x.track.id,
      ),
    ).toEqual([2, 4]);
    expect(
      similarClips(tracks, tracks[1], 0).map((x) => x.track.id),
    ).not.toContain(3);
  });
});
