import { describe, expect, it } from "vitest";
import { audioResult } from "../src/exportAudio";
import { generateVariants } from "../src/aiCapabilities";
import { renderProject } from "../src/engine";
import { makeComposition, makeLayer, makeProject, variationFeatures, varyProject } from "../src/model";
import { shouldLoopPlayback } from "../src/playback";
import { levelMatchedClip, previewScene, sceneDefaults, sceneLimit } from "../src/scenePreview";

function clip(value = 0.1, frames = 200) {
  return audioResult(new Float32Array(frames).fill(value), new Float32Array(frames).fill(-value / 2), 1000);
}

describe("temporary game scene previews", () => {
  it.each([
    ["once", 1, 0], ["walk", 8, 3360], ["run", 12, 3190], ["pickup", 8, 980],
    ["combo", 6, 1540], ["fire", 16, 1350], ["custom", 8, 1400],
  ] as const)("places %s attacks on the sample grid", (mode, count, lastFrame) => {
    const { audio, at } = previewScene([clip(0.2, 15)], { ...sceneDefaults, mode });
    expect(at).toHaveLength(count);
    expect(at.at(-1)).toBe(lastFrame);
    for (const i of at) {
      expect(audio.left[i]).toBeCloseTo(0.2);
      expect(audio.right[i]).toBeCloseTo(-0.1);
      if (i) expect(audio.left[i - 1]).toBe(0);
    }
  });
  it("rotates every selected clip without immediate repeats, even across shuffles", () => {
    const sounds = [clip(0.1), clip(0.2), clip(0.3)];
    const scene = previewScene(sounds, sceneDefaults);
    expect(previewScene(sounds, sceneDefaults).order).toEqual(scene.order);
    expect(new Set(scene.order.slice(0, 3)).size).toBe(3);
    for (const [i, index] of scene.order.entries()) {
      if (i) expect(index).not.toBe(scene.order[i - 1]);
      expect(scene.audio.left[scene.at[i]]).toBe(sounds[index].left[0]);
    }
    expect(previewScene(sounds, { ...sceneDefaults, seed: 122 }).order).not.toEqual(scene.order);
  });
  it("compensates only the combined playback on overload and reports the original peak", () => {
    const a = clip(0.75, 150), bed = clip(0.2, 500);
    const before = structuredClone([a, bed]);
    const { audio, solo } = previewScene([a], { ...sceneDefaults, mode: "custom", rate: 10, repeats: 3 }, bed);
    expect(audio.sourcePeak).toBeCloseTo(1.6);
    expect(audio.gainReduction).toBeCloseTo(0.98 / 1.6);
    expect(audio.peak).toBeCloseTo(0.98);
    expect(audio.left[100]).toBeCloseTo(0.98);
    expect(audio.right[100]).toBeCloseTo(-0.49);
    expect(audio.rms).toBeCloseTo(audioResult(audio.left, audio.right, audio.sampleRate).rms);
    expect(solo?.gainReduction).toBe(audio.gainReduction);
    expect(solo?.left.length).toBe(audio.left.length);
    expect(solo?.left[100]).toBeCloseTo(1.5 * audio.gainReduction);
    expect([a, bed]).toEqual(before);
  });
  it("avoids replaying empty timeline space after the final trigger", () => {
    const padded = clip(0, 10000);
    padded.right[100] = 0.5;
    const { audio } = previewScene([padded], sceneDefaults);
    expect(audio.right[3460]).toBeCloseTo(0.5);
    expect(audio.left.length).toBe(3511);
    expect(previewScene([padded], { ...sceneDefaults, mode: "once" }).audio.left.length).toBe(10000);
  });
  it("aligns the RMS of cards and scene triggers identically without mutating the source", () => {
    const a = clip(0.18), b = clip(0.07), silence = clip(0);
    const matched = levelMatchedClip(a, b);
    expect(matched.rms).toBeCloseTo(a.rms);
    expect(levelMatchedClip(a, silence)).toBe(silence);
    const scene = previewScene([a, b], { ...sceneDefaults, matchLevels: true });
    expect(scene.audio.left[scene.at[scene.order.indexOf(1)]]).toBeCloseTo(matched.left[0]);
    expect(b.left[0]).toBeCloseTo(0.07);
  });
  it("layers or repeats the background independently of the triggered sound", () => {
    const a = clip(0.1), bed = clip(0.2, 300);
    const once = previewScene([a], sceneDefaults, bed);
    const loop = previewScene([a], { ...sceneDefaults, repeatBackground: true }, bed);
    expect(once.audio.left[100]).toBeCloseTo(0.2);
    expect(once.audio.left[350]).toBe(0);
    expect(loop.audio.left[350]).toBeCloseTo(0.1);
    expect(loop.audio.left.at(-1)).toBe(0);
  });
  it("fades between tracks and bounds overlaps to leave both short clips audible", () => {
    const a = clip(0.2, 2000), b = clip(0.8, 3000);
    const options = { ...sceneDefaults, mode: "transition" as const, crossfade: 3, backgroundGain: 1 };
    const { switchAt, overlap, audio } = previewScene([a], options, b);
    expect([switchAt, overlap, audio.left.length]).toEqual([1000, 1000, 4000]);
    expect(audio.left[999]).toBeCloseTo(0.2);
    expect(audio.left[1499]).toBeCloseTo(0.5);
    expect(audio.left[1999]).toBeCloseTo(0.8);
    const cut = previewScene([a], { ...options, crossfade: 0 }, b);
    expect(cut.audio.left[1999]).toBeCloseTo(0.2);
    expect(cut.audio.left[2000]).toBeCloseTo(0.8);
  });
  it("bounds the preview and never inherits the main playback loop", () => {
    const { audio, limited } = previewScene([clip(0.25, 15000)], { ...sceneDefaults, mode: "once" });
    expect(limited).toBe(true);
    expect(audio.left.length).toBe(1000 * sceneLimit);
    expect(audio.left.at(-1)).toBe(0);
    expect(shouldLoopPlayback("scene-mix", true)).toBe(false);
    expect(shouldLoopPlayback("scene-solo", true)).toBe(false);
  });
  it("rejects invalid inputs and budgets", () => {
    const a = clip();
    for (const options of [{ rate: NaN }, { rate: 21 }, { repeats: 1.5 }, { repeats: 10000 }, { backgroundGain: Infinity }])
      expect(() => previewScene([a], { ...sceneDefaults, ...options })).toThrow();
    expect(() => previewScene([], sceneDefaults)).toThrow();
    expect(() => previewScene(Array(6).fill(a), sceneDefaults)).toThrow();
    expect(() => previewScene([a], { ...sceneDefaults, mode: "transition" })).toThrow();
    expect(() => previewScene([a], sceneDefaults, { ...a, sampleRate: 48000 })).toThrow();
    expect(() => previewScene([clip(NaN)], sceneDefaults)).toThrow();
  });
});

describe("preserving variation features", () => {
  const build = () => {
    const group = makeProject("Nested");
    group.duration = 0.42;
    group.inputs.push(makeLayer({ name: "Noise", duration: 0.25, wave: "noise", gain: 0.6, pan: 0.1 }));
    const p = makeProject("Steps");
    p.duration = 0.55;
    p.inputs.push(makeComposition(group), makeLayer({ name: "Step", duration: 0.36 }));
    return p;
  };
  it("preserves speed-sensitive pitch, including nested windows, without altering other random draws", () => {
    const p = build(), full = varyProject(p, 15, 0.5);
    const held = varyProject(p, 15, 0.5, ["pitch", "pan"]);
    const child = held.inputs[0].player.mix!;
    expect(child.duration).toBe(0.42);
    expect(child.inputs[0].speed).toBe(1);
    expect(child.inputs[0].pan).toBe(0.1);
    expect(held.inputs[0].duration).toBe(p.inputs[0].duration);
    expect(held.inputs[1].speed).toBe(1);
    expect(held.inputs[1].player.frequency).toBe(p.inputs[1].player.frequency);
    expect(held.inputs[1].player.noiseSeed).toBe(full.inputs[1].player.noiseSeed);
    expect(held.inputs[1].gain).toBe(full.inputs[1].gain);
    const fixed = varyProject(p, 15, 0.5, ["duration", "gain", "texture"]);
    expect(fixed.inputs[1].player.frequency).toBe(full.inputs[1].player.frequency);
    expect(fixed.inputs[1].duration).toBe(p.inputs[1].duration);
    expect(fixed.inputs[1].gain).toBe(p.inputs[1].gain);
    expect(fixed.inputs[1].player.noiseSeed).toBe(p.inputs[1].player.noiseSeed);
  });
  it("keeps every sample identical with all features preserved, including after project validation", () => {
    const p = build(), before = structuredClone(p);
    const [v] = generateVariants(p, { preserve: variationFeatures, count: 1 });
    expect(renderProject(v, 8000).left).toEqual(renderProject(p, 8000).left);
    expect(p).toEqual(before);
    expect(() => generateVariants(p, { preserve: ["gain", "gain"] })).toThrow();
    expect(() => generateVariants(p, { preserve: ["unknown" as never] })).toThrow();
  });
});
