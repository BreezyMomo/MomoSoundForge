import { describe, expect, it } from "vitest";
import { projectScoreIssues } from "../src/aiAuthoring";
import { renderProject } from "../src/engine";
import { DEFAULT_EXPORT, exportWav, loopDurationSeconds, makeLoop, prepareExport } from "../src/exportAudio";
import { catalogs, t } from "../src/i18n";
import { parseProject } from "../src/model";
import { setProjectTempo } from "../src/projectTempo";
import { packProject, unpackProject } from "../src/resourcePackage";
import { moodFor, moodOptions, moodProject, referenceProfile } from "../src/studio/moodScore";
import { feelings, type ReferenceClip } from "../src/studio/referenceClips";

describe("music from player feelings", () => {
  it("uses an explicit listener label first and never guesses a mood for unmatched or negated input", () => {
    expect(moodFor("欢乐流畅，别太紧张")).toBe("joy");
    expect(moodFor("relief after a narrow win")).toBe("calm");
    expect(moodFor("战斗结束后，回到村里放松下来")).toBe("calm");
    expect(moodFor("explore the village with a joyful tune")).toBe("joy");
    expect(moodFor("不想要恐怖，想要神秘")).toBe("mystery");
    expect(moodFor("not too scary")).toBeUndefined();
    expect(moodFor("第一个房间")).toBeUndefined();
    expect(moodFor("高兴", "Anxious, tense")).toBe("tense");
    const ids = moodOptions.map(o => o.id);
    for (const [label] of feelings) expect(ids).toContain(moodFor("", label));
    for (const { id, nameKey, hintKey } of moodOptions) {
      for (const catalog of Object.values(catalogs)) {
        expect(catalog[hintKey]).toBeTruthy();
        expect(moodFor(catalog[nameKey])).toBe(id);
      }
    }
    expect(() => moodProject("__proto__", 0)).toThrow();
  });

  it.each(moodOptions)("builds two distinct, editable loops for $id", ({ id, nameKey, bpm }) => {
    const a = moodProject(id, 0), b = moodProject(id, 1);
    expect(a.name).toContain(t(nameKey));
    expect(a).toEqual(moodProject(id, 0));
    for (const p of [a, b]) {
      expect(p.inputs).toHaveLength(3);
      expect(p.assets).toEqual({});
      expect(p.bpm).toBe(bpm);
      expect(loopDurationSeconds(p.loopRegion!)).toBeCloseTo(16 * 60 / bpm, 4);
      expect(projectScoreIssues(parseProject(p))).toEqual([]);
      expect(projectScoreIssues(setProjectTempo(p, 150))).toEqual([]);
      const audio = renderProject(p, 8000);
      const loop = makeLoop(audio, p.loopRegion!);
      expect(audio.sourcePeak).toBeLessThan(0.98);
      expect(audio.rms).toBeGreaterThan(0.03);
      expect(loop.left.length).toEqual(audio.left.length);
      for (const channel of [loop.left, loop.right]) {
        expect(Math.abs(channel[0] - channel.at(-1)!)).toBeLessThan(0.001);
        expect(Math.abs(channel.at(-2)!)).toBeLessThan(0.001);
      }
      for (const track of p.inputs) {
        expect(audio.inputs[track.id].some(v => Math.abs(v) > 0.01)).toBe(true);
        expect(track.player.score?.bpm).toBe(bpm);
      }
    }
    for (const [i, part] of b.inputs.entries()) {
      expect(part.player.score!.notes.length).toBeGreaterThan(a.inputs[i].player.score!.notes.length);
    }
  });

  it("uses only arousal and valence, defaulting missing listener scores to neutral", () => {
    const point = { x: 0, y: 0, color: "#888888", letter: "A" };
    const clip: ReferenceClip = {
      id: 28, source: null, ratings: {}, views: { all: point, usa: point, china: point },
      affect: [3.2, 1, 2, 3, 4, 2, 6, 7, 8, 6.7, 9],
    };
    expect(referenceProfile(clip)).toEqual({ arousal: 3.2, valence: 6.7 });
    clip.affect[0] = null;
    expect(referenceProfile(clip)).toEqual({ arousal: 5, valence: 6.7 });
    clip.affect[9] = null;
    expect(moodProject("calm", 1, referenceProfile(clip))).toEqual(moodProject("calm", 1));
    for (const invalid of [NaN, Infinity, 0, 10]) {
      expect(() => moodProject("joy", 0, { arousal: invalid, valence: 5 })).toThrow();
      expect(() => moodProject("joy", 0, { arousal: 5, valence: invalid })).toThrow();
    }
  });

  it("voices nearby references differently, even at the same rounded tempo", () => {
    const dark = moodProject("joy", 1, { arousal: 5.1, valence: 5.3 });
    const bright = moodProject("joy", 1, { arousal: 5.1, valence: 5.5 });
    expect(dark.bpm).toBe(bright.bpm);
    const filter = (p: typeof dark) => p.inputs[0].player.score!.instruments[0].regions[0].synth!.defaults.cutoff;
    expect(filter(bright)).toBeGreaterThan(filter(dark));
    const a = renderProject(dark, 8000), b = renderProject(bright, 8000);
    expect(a.left.some((v, i) => Math.abs(v - b.left[i]) > 0.01)).toBe(true);
  });

  it.each(moodOptions)("keeps the $id motif in a four-bar loop at both ends of the rating scale", ({ id, bpm }) => {
    const slow = moodProject(id, 1, { arousal: 1, valence: 5 });
    const fast = moodProject(id, 1, { arousal: 9, valence: 5 });
    expect(slow.bpm).toBeLessThan(bpm);
    expect(fast.bpm).toBeGreaterThan(bpm);
    for (const p of [slow, fast]) {
      expect(projectScoreIssues(parseProject(p))).toEqual([]);
      expect(loopDurationSeconds(p.loopRegion!)).toBeCloseTo(960 / p.bpm!, 4);
      for (const part of p.inputs) expect(part.player.score?.bpm).toBe(p.bpm);
    }
    const motif = (p: typeof fast) => p.inputs.map(l => l.player.score!.notes.map(n => [n.midi, n.start]));
    expect(motif(slow)).toEqual(motif(fast));
    expect(motif(fast)).toEqual(motif(moodProject(id, 1)));
    const first = (p: typeof fast) => p.inputs[0].player.score!.notes[0];
    expect(first(fast).duration).toBeLessThan(first(slow).duration);
    expect(first(fast).velocity).toBeGreaterThan(first(slow).velocity);
  });

  it.each([undefined, { arousal: 7.1, valence: 3.6 }])("reopens and exports the exact loop heard in the chosen preview (%j)", async profile => {
    const p = moodProject("joy", 1, profile);
    expect(p).toEqual(moodProject("joy", 1, profile));
    expect(p.assets).toEqual({});
    const copy = await unpackProject(await packProject(p));
    const heard = renderProject(p);
    const exported = prepareExport(renderProject(copy), { ...DEFAULT_EXPORT, loopOnly: true }, copy.loopRegion);
    expect(exported.left.every((v, i) => v === heard.left[i])).toBe(true);
    expect(exported.right.every((v, i) => v === heard.right[i])).toBe(true);
    expect(exportWav(exported, false).byteLength).toBe(44 + 4 * heard.left.length);
  });
});
