import { describe, expect, it } from "vitest";
import {
  applyLoopCrossfade,
  audioResult,
  DEFAULT_EXPORT,
  loopDurationSeconds,
  loopFrames,
  makeLoop,
  prepareExport,
  seamPreview,
  settingsForExportDialog,
} from "../src/exportAudio";
import { barCount } from "../src/projectTempo";

describe("export range", () => {
  const project = {
    duration: 35,
    loopRegion: { start: 0, end: 32.25, crossfade: 0.25 },
  };

  it("opens on the auditioned range while retaining the other export settings", () => {
    const previous = { ...DEFAULT_EXPORT, mono: true, prefix: "game-", tail: 0.3 };
    const loop = settingsForExportDialog(previous, project, true);
    expect(loop).toEqual({ ...previous, loopOnly: true });
    expect(previous.loopOnly).toBe(false);
    expect(settingsForExportDialog(loop, project, false)).toEqual(previous);
    expect(settingsForExportDialog(loop, {}, true)).toEqual(previous);
    expect(loop.loopOnly).toBe(true);
  });

  it("counts musical bars using the audible cycle, excluding the overlap", () => {
    const seconds = loopDurationSeconds(project.loopRegion);
    expect(seconds).toBe(32);
    expect(barCount(seconds, 120)).toBe(16);
    expect(project.duration).toBe(35);
  });

  it("honors a manual switch to the full mix, including its trailing silence", () => {
    const samples = new Float32Array(4800).fill(0.5);
    const rendered = audioResult(samples, samples, 48000);
    const loopRegion = { start: 0.01, end: 0.09, crossfade: 0.005 };
    const settings = settingsForExportDialog({ ...DEFAULT_EXPORT, tail: 0.02 }, { loopRegion }, true);
    const loop = prepareExport(rendered, settings, loopRegion);
    const full = prepareExport(rendered, { ...settings, loopOnly: false }, loopRegion);
    expect(loop.left.length / loop.sampleRate).toBe(loopDurationSeconds(loopRegion));
    expect(loop.exportInfo?.silenceSeconds).toBe(0);
    expect(full.left.length / full.sampleRate).toBe(0.12);
    expect(full.exportInfo?.silenceSeconds).toBe(0.02);
  });
});

describe("shared loop frames", () => {
  const input = Float32Array.from({ length: 12 }, (_, i) => i);
  const rendered = audioResult(input, input, 10);
  it("writes just the overlap after an intro, matching the exported loop and seam", () => {
    const region = { start: 0.2, end: 1.1, crossfade: 0.3 };
    const frames = loopFrames(region, rendered.sampleRate);
    const output = new Float32Array(7).fill(-1);
    applyLoopCrossfade(input, output, frames, 2);
    expect(Array.from(output)).toEqual([-1, -1, 8, 6, 4, -1, -1]);
    const cycle = makeLoop(rendered, region);
    expect(Array.from(cycle.left)).toEqual([8, 6, 4, 5, 6, 7]);
    expect(Array.from(seamPreview(cycle).left)).toEqual([5, 6, 7, 8, 6, 4]);
    expect(loopDurationSeconds(region, 10)).toBe(cycle.left.length / 10);
  });

  it("handles a single overlapping frame, no overlap and an odd frame count", () => {
    const region = { start: 0.21, end: 0.71, crossfade: 0.1 };
    expect(Array.from(makeLoop(rendered, region).left)).toEqual([4, 3, 4, 5]);
    expect(Array.from(makeLoop(rendered, { ...region, crossfade: 0 }).left)).toEqual([2, 3, 4, 5, 6]);
    expect(loopFrames({ ...region, end: 0.8, crossfade: 0.29 }, 10, 7))
      .toEqual({ start: 2, end: 7, cross: 2, length: 3 });
  });
});
