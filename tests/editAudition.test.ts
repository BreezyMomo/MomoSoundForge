import { describe, expect, it } from "vitest";
import { auditionExcerpt, editAuditionWindow, listenToTrack, trackInMix } from "../src/editAudition";
import { renderProject } from "../src/engine";
import { audioResult } from "../src/exportAudio";
import { emptyScore } from "../src/instruments";
import { encodeSamples, makeComposition, makeLayer, makeProject, type Project } from "../src/model";
import { isolatedNode } from "../src/nodeTree";

const bells = { path: [], id: "bells" };
// The delayed entrance and seven attacks of the 35-second arrangement, using
// a generated sample so the test works offline with no local project or library.
function arrangement(): Project {
  const assetId = "tone", sampleRate = 8000;
  const score = {
    ...emptyScore(),
    instruments: [{ id: "chimes", name: "Chimes", regions: [{
      id: "key", assetId, rootMidi: 83, keyLow: 76, keyHigh: 90, velocityLow: 1, velocityHigh: 127,
      articulation: "strike", roundRobin: 0, tuneCents: 0, gainDb: 0, releaseSeconds: 0.1,
    }] }],
    notes: [
      [0.046, 0.67, 88, 68], [1.564, 0.42, 86, 58], [8.034, 0.77, 88, 69], [10.028, 0.56, 86, 57],
      [16.556, 0.3, 78, 53], [17.016, 0.4, 81, 56], [17.558, 0.44, 83, 63],
    ].map(([start, duration, midi, velocity], i) => ({
      id: "n" + i, instrumentId: "chimes", start, duration, midi, velocity, articulation: "strike",
    })),
  };
  return {
    ...makeProject("Late entrance"), duration: 35, bpm: 120,
    loopRegion: { start: 0, end: 32.25, crossfade: 0.25 },
    assets: {
      [assetId]: { id: assetId, name: "Bell", sampleRate, channels: [encodeSamples(
        Float32Array.from({ length: 4000 }, (_, i) => 0.4 * Math.sin(i * 0.7)),
      )] },
    },
    inputs: [
      makeLayer({ id: "intro", start: 0, duration: 0.5 }),
      makeLayer({ id: bells.id, type: "instrument", start: 16, duration: 11.34, score,
        attack: 0, release: 0, decay: 0, cutoff: 22000 }),
    ],
  };
}

describe("edit audition in work and isolated-track time", () => {
  it("includes the delayed bell attack in both renders without playing the intro", () => {
    const root = arrangement();
    const mix = editAuditionWindow(root, 0, bells);
    expect(mix.audio.start).toBeCloseTo(15.843);
    expect(mix.audio.end).toBeCloseTo(19.843);
    expect(mix.timeline).toEqual(mix.audio);
    const solo = editAuditionWindow(root, 0, bells, true);
    expect(solo).toEqual({ audio: { start: 0, end: 4 }, timeline: { start: 16, end: 20 } });
    const heard = auditionExcerpt(renderProject(root, 4000), mix.audio);
    const isolated = auditionExcerpt(renderProject(isolatedNode(root, bells), 4000), solo.audio);
    expect(heard.peak).toBeGreaterThan(0.01);
    expect(isolated.peak).toBeGreaterThan(0.01);
    expect(heard.left).toHaveLength(16000);
    const lead = Math.round((solo.timeline.start - mix.timeline.start) * heard.sampleRate);
    expect(heard.left.subarray(0, lead).some(value => value !== 0)).toBe(false);
    expect(heard.left.subarray(lead, lead + 4000)).toEqual(isolated.left.subarray(0, 4000));
  });

  it("chooses the nearest note, including the next loop pass and a partial trailing audition", () => {
    const root = arrangement();
    const near = editAuditionWindow(root, 20.42, bells, true);
    expect(near.audio.start).toBeCloseTo(3.837);
    expect(near.timeline.start).toBeCloseTo(19.837);
    const tail = editAuditionWindow(root, 24.76, bells, true);
    expect(tail.audio.start).toBeCloseTo(8.599);
    expect(tail.audio.end).toBeCloseTo(11.34);
    expect(tail.timeline.end).toBeCloseTo(27.34);
    const clip = root.inputs[1], score = clip.player.score!;
    Object.assign(clip, { start: 1.5, sourceStart: 1, sourceEnd: 3, duration: 30, loop: true, speed: 2 });
    score.notes = [{ ...score.notes[0], start: 2.4 }];
    // At 17.47 s the next pass starts in 30 ms. Its first attack is at 17.60 s.
    const repeated = editAuditionWindow(root, 17.47, bells);
    expect(repeated.audio.start).toBeCloseTo(17.42);
    expect(repeated.audio.end).toBeCloseTo(21.42);
  });

  it("maps the isolated buffer to the group position, preserving reverse cursor direction", () => {
    const clip = makeLayer({ id: "hit", start: 2, duration: 2.5 });
    const group = makeComposition({ ...makeProject("Child"), duration: 12, inputs: [clip] },
      { id: "group", start: 4, reverse: true });
    const root = { ...makeProject("Work"), duration: 20, inputs: [group] };
    const range = editAuditionWindow(root, 12, { path: [group.id], id: clip.id }, true);
    expect(range.audio).toEqual({ start: 0, end: 2.5 });
    expect(range.timeline).toEqual({ start: 14, end: 11.5 });
  });

  it("plays a short effect intact and bounds longer work previews to the project and tempo", () => {
    const effect = { ...makeProject("Tap"), duration: 0.31, inputs: [makeLayer({ duration: 0.3 })] };
    const whole = editAuditionWindow(effect, 0.28);
    const rendered = renderProject(effect, 4000);
    expect(whole.audio).toEqual({ start: 0, end: 0.31 });
    expect(auditionExcerpt(rendered, whole.audio)).toBe(rendered);
    const root = arrangement();
    expect(editAuditionWindow(root, 34.97).audio).toEqual({ start: 34, end: 35 });
    expect(editAuditionWindow({ ...root, bpm: 40 }, 0).audio.end).toBe(6);
    expect(editAuditionWindow({ ...root, bpm: 300 }, 0).audio.end).toBe(2);
  });
});

describe("disposable audition cuts", () => {
  it("rounds to frames and fades only new edges for 3 ms, leaving cached channels untouched", () => {
    const original = audioResult(new Float32Array(20).fill(3), new Float32Array(20).fill(-3), 1000);
    const cut = auditionExcerpt(original, { start: 0.0052, end: 0.0149 });
    expect([...cut.left]).toEqual([0, 1, 2, 3, 3, 3, 3, 2, 1, 0]);
    expect([...cut.right]).toEqual([-0, -1, -2, -3, -3, -3, -3, -2, -1, -0]);
    expect(auditionExcerpt(original, { start: 0, end: 0.01 }).left[0]).toBe(3);
    expect(auditionExcerpt(original, { start: 0.01, end: 1 }).right.at(-1)).toBe(-3);
    expect(original.left.every(value => value === 3)).toBe(true);
    expect(original.right.every(value => value === -3)).toBe(true);
    expect(() => auditionExcerpt(original, { start: 1, end: 2 })).toThrow("error.project");
  });
});

describe("audition mix state", () => {
  const child = { path: ["group"], id: "target" };
  const groupAddress = { path: [], id: "group" };
  function grouped() {
    const target = makeLayer({ id: child.id, start: 0.3, duration: 0.4, automation: {
      gain: [{ time: 0, value: 0.4 }, { time: 1, value: 0.9 }],
    } });
    const group = makeComposition({ ...makeProject("Band"), duration: 1, echo: 0.2,
      inputs: [target, makeLayer({ id: "other" })] }, { id: "group", start: 0.5 });
    return { ...makeProject("Mix"), duration: 3, inputs: [group, makeLayer({ id: "outside" })] };
  }
  it("includes a soloed child and its ancestors, respects ancestor solos, and ignores muted solos", () => {
    const root = grouped();
    const [group, outside] = root.inputs;
    const [target, other] = group.player.mix!.inputs;
    target.solo = true;
    expect(trackInMix(root, child)).toBe(true);
    expect(trackInMix(root, groupAddress)).toBe(true);
    expect(trackInMix(root, { ...child, id: other.id })).toBe(false);
    expect(trackInMix(root, { path: [], id: outside.id })).toBe(false);
    group.solo = true;
    expect(trackInMix(root, { ...child, id: other.id })).toBe(true);
    group.muted = true;
    expect(trackInMix(root, child)).toBe(false);
    expect(trackInMix(root, { path: [], id: outside.id })).toBe(true);
  });
  it("isolates a muted nested track in place, retaining automation and group processing only in the preview", () => {
    const root = grouped();
    const [group, outside] = root.inputs;
    const [target, other] = group.player.mix!.inputs;
    outside.solo = other.solo = true;
    target.muted = group.muted = true;
    const before = structuredClone(root);
    const isolated = listenToTrack(root, child);
    const mix = isolated.inputs[0].player.mix!;
    expect(isolated.inputs[0]).toMatchObject({ start: 0.5, muted: false, solo: false });
    expect(isolated.inputs[1].muted).toBe(true);
    expect(mix.echo).toBe(0.2);
    expect(mix.inputs[0]).toMatchObject({ start: 0.3, muted: false, solo: false, automation: target.automation });
    expect(mix.inputs[1].muted).toBe(true);
    const heard = renderProject(isolated, 4000);
    expect(heard.left.subarray(0, 3200).some(v => v !== 0)).toBe(false);
    expect(heard.left.subarray(3200, 4800).some(v => Math.abs(v) > 0.01)).toBe(true);
    expect(root).toEqual(before);
  });
});
