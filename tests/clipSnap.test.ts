import { describe, expect, it } from "vitest";
import { barSeconds } from "../src/barSnap";
import { clipBarNudge, clipSnapShift } from "../src/clipSnap";
import { makeLayer } from "../src/model";
import { editClip } from "../src/timeline";

describe("bar-aligned clip edits", () => {
  it("uses the outer ruler for movement and only the dragged edge when trimming", () => {
    const clip = { start: 1.25, duration: 2.5 };
    expect(clipSnapShift(clip, "move", [], 0.1, 120)).toBe(0.75);
    expect(clipSnapShift(clip, "start", [], 0.1, 120)).toBe(0.75);
    expect(clipSnapShift(clip, "end", [], 0.1, 120)).toBe(0.25);
    const source = makeLayer({ start: 0.25, duration: 4, sourceEnd: 2.5 });
    const offset = 1;
    const displayed = { ...source, start: source.start + offset };
    const delta = clipSnapShift(displayed, "start", [], 0.1, 120);
    const next = { ...source, ...editClip(source, "start", delta, 8, 1e-6) };
    expect(next.start + offset).toBe(2);
    expect(next.sourceStart).toBe(0.75);
    expect(next.speed).toBe(source.speed);
    expect(next.start + next.duration).toBe(source.start + source.duration);
  });

  it("preserves cursor, marker and neighbouring edge magnets within tolerance", () => {
    const clip = { start: 1.25, duration: 1.5 };
    expect(clipSnapShift(clip, "move", [1.3], 0.1, 120)).toBeCloseTo(0.05);
    expect(clipSnapShift(clip, "move", [1.3, 2.73], 0.1, 120)).toBeCloseTo(-0.02);
    expect(clipSnapShift(clip, "move", [1.25, 2.73], 0.1, 120)).toBe(0);
    expect(clipSnapShift(clip, "move", [1.37], 0.1, 120)).toBe(0.75);
    expect(clipSnapShift(clip, "move", [1.37], 0.1)).toBe(0);
    expect(clipSnapShift(clip, "move", [2.8], 0.1)).toBeCloseTo(0.05);
  });

  it("avoids collapsing short clips and keeps bar-aligned keyboard steps at fractional tempi", () => {
    expect(clipSnapShift({ start: 0.25, duration: 0.2 }, "end", [], 0.1, 120)).toBe(0);
    expect(clipSnapShift({ start: 1.25, duration: 0.2 }, "start", [], 0.1, 120)).toBe(0);
    expect(clipBarNudge({ start: 0, duration: 0.8 }, "end", -1, 120)).toBe(0);
    const bar = barSeconds(113);
    const clip = { start: Number(bar.toFixed(6)), duration: 1 };
    expect(clip.start + clipBarNudge(clip, "move", 1, 113)).toBeCloseTo(2 * bar, 9);
    expect(clip.start + clipBarNudge(clip, "move", -1, 113)).toBeCloseTo(0, 9);
    expect(clipBarNudge({ start: 1, duration: 2 }, "move", -1, 120)).toBe(-1);
    expect(clipBarNudge({ start: 1, duration: 2 }, "move", 1, 120)).toBe(1);
  });
});
