import { describe, expect, it } from "vitest";
import { referencePicks, targetLabel } from "../src/studio/moodReferences";
import { moodFor, moodOptions } from "../src/studio/moodScore";
import type { ReferenceClip } from "../src/studio/referenceClips";

const calm = "Calm, relaxing, serene";
const pride = "Proud, strong";
const fear = "Scary, fearful";

function clip(
  id: number, ratings: Record<string, number>, arousal: number | null = null, source: string | null = null,
): ReferenceClip {
  const point = { x: 200, y: 100, color: "#123456", letter: "E" };
  return {
    id, source, ratings, affect: [arousal, ...Array(10).fill(null)],
    views: { all: point, usa: point, china: point },
  };
}

describe("reference clips for a writing direction", () => {
  it("defaults to the corresponding listener label for every writing direction", () => {
    for (const { id } of moodOptions) {
      expect(moodFor("", targetLabel(id, ""))).toBe(id);
    }
    expect(targetLabel("dream", "")).toBe("Dreamy");
    expect(targetLabel("victory", "")).toBe("Triumphant, heroic");
    expect(targetLabel("joy", "")).toBe("Joyful, cheerful");
  });

  it("matches more specific words within the chosen direction, even after another feeling", () => {
    const scene = "先松一口气，再有一点自豪，但不要恐怖";
    expect(targetLabel("victory", scene)).toBe(pride);
    expect(targetLabel("calm", scene)).toBe(calm);
    expect(targetLabel("tense", scene)).toBe("Anxious, tense");
    expect(targetLabel("dream", "beautiful night after a battle")).toBe("Beautiful");
    expect(targetLabel("", scene)).toBe(calm);
    expect(targetLabel("", "level 8")).toBeUndefined();
    expect(targetLabel("unknown", scene)).toBeUndefined();
  });

  it("rewards requested nuances, penalizes excluded ones, and requires a primary match", () => {
    const tracks = [
      clip(1, { [calm]: 90, [fear]: 80 }),
      clip(2, { [calm]: 80 }),
      clip(3, { [calm]: 79, [pride]: 40 }),
      clip(4, { [calm]: 74, [fear]: 10 }),
      clip(5, { [pride]: 100 }),
      clip(6, { [calm]: 60, [fear]: 70, [pride]: 95 }),
    ];
    const picks = referencePicks(tracks, "calm", "放松又自豪，避免恐怖", 0);
    expect(picks.map((t) => t.id)).toEqual([3, 2, 4]);
    expect(referencePicks([tracks[1]], "calm", "不要放松", 0)).toEqual([tracks[1]]);
    expect(referencePicks(tracks, "dream", "", 0)).toEqual([]);
  });

  it("varies secondary labels and arousal across close scores, paging without repeats", () => {
    const tracks = [
      clip(1, { [calm]: 92, Dreamy: 30 }, 5),
      clip(2, { [calm]: 91, Dreamy: 32 }, 5.2),
      clip(3, { [calm]: 90, [pride]: 40 }, 5),
      clip(4, { [calm]: 89, Dreamy: 35 }, 7),
      clip(5, { [calm]: 88, Dreamy: 36 }, 5),
      clip(6, { [calm]: 87, Dreamy: 37 }, 5),
    ];
    const before = structuredClone(tracks);
    const ids = (page: number) => referencePicks(tracks, "calm", "", page).map((t) => t.id);
    expect(ids(0)).toEqual([1, 3, 4]);
    expect(ids(1)).toEqual([2, 5, 6]);
    expect(ids(2)).toEqual(ids(0));
    expect(tracks).toEqual(before);
  });

  it("uses the best clip per source, with distinct IDs for clips of unknown origin", () => {
    const a = clip(1, { [calm]: 59 }, null, "same");
    const b = clip(2, { [calm]: 77 }, null, "same");
    const c = clip(3, { [calm]: 62 });
    const d = clip(4, { [calm]: 62 });
    expect(referencePicks([d, a, b, c], "calm", "", 0)).toEqual([b, c, d]);
    expect(referencePicks([a, b, c], "calm", "", 1)).toEqual([c, b]);
    expect(referencePicks([], "calm", "", 0)).toEqual([]);
  });
});
