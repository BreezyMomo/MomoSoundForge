import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { barSeconds, snapToBar } from "../src/barSnap";
import { moveLoopEdge, planLoopBars, shiftLoopBar } from "../src/loopBars";
import { loopDurationSeconds } from "../src/exportAudio";
import { makeProject, parseProject, projectDocument, SAMPLE_RATE } from "../src/model";
import { ProjectTools } from "../src/ProjectTools";
import { t } from "../src/i18n";

describe("loop length in musical bars", () => {
  it("moves both edges together, preserving the original offset and overlap", () => {
    const loop = { start: 2.75, end: 12.875, crossfade: .125 };
    const next = shiftLoopBar(loop, 30, 96, 1)!;
    expect(next).toEqual({ start: 5.25, end: 15.375, crossfade: .125 });
    expect(loopDurationSeconds(next)).toBe(loopDurationSeconds(loop));
    expect(shiftLoopBar(next, 30, 96, -1)).toEqual(loop);
  });

  it("does not shorten a loop to move past either end of the project", () => {
    const loop = { start: 0, end: 8.25, crossfade: .25 };
    expect(shiftLoopBar(loop, 10, 120, -1)).toBeUndefined();
    expect(shiftLoopBar(loop, 10, 120, 1)).toBeUndefined();
    expect(shiftLoopBar(loop, 10.25, 120, 1)?.end).toBe(10.25);
  });

  it("starts counting at 1 and adds the overlap after the audible bar count", () => {
    const plan = planLoopBars(2, 16, 120, 35, 0.25);
    expect(plan).toEqual({ kind: "fit", region: { start: 2, end: 34.25, crossfade: 0.25 } });
    if (plan.kind !== "fit") throw Error("Expected a full loop");
    const project = { ...makeProject("bars"), duration: 35, bpm: 120, loopRegion: plan.region };
    const reopened = parseProject(projectDocument(project));
    expect(reopened.duration).toBe(35);
    expect(loopDurationSeconds(reopened.loopRegion!)).toBe(32);
  });

  it("requests explicit approval when the last bar fits but its overlap does not", () => {
    expect(planLoopBars(1, 16, 120, 32, 0.25)).toEqual({
      kind: "reduceOverlap", region: { start: 0, end: 32, crossfade: 0 },
    });
    expect(planLoopBars(3, 4, 120, 12.125, 0.25)).toEqual({
      kind: "reduceOverlap", region: { start: 4, end: 12.125, crossfade: 0.125 },
    });
    expect(planLoopBars(1, 1, 120, 30, 5)).toEqual({
      kind: "reduceOverlap", region: { start: 0, end: 4, crossfade: 2 },
    });
    expect(planLoopBars(1, 4, 120, 8, 0).kind).toBe("fit");
  });

  it("never shortens a requested cycle or grows the project to fit", () => {
    expect(planLoopBars(3, 4, 120, 11.9, 0)).toEqual({ kind: "outside", available: 3 });
    expect(planLoopBars(9, 4, 120, 8, 0)).toEqual({ kind: "outside", available: 0 });
    for (const n of [0, -1, 1.25, NaN, Infinity]) {
      expect(planLoopBars(n, 1, 120, 10, 0).kind).toBe("invalid");
      expect(planLoopBars(1, n, 120, 10, 0).kind).toBe("invalid");
    }
  });

  it("retains the tempo grid at fractional millisecond tempos", () => {
    const step = barSeconds(137);
    expect(snapToBar(step * 1.51, 137)).toBe(2 * step);
    const plan = planLoopBars(4, 12, 137, 15 * step, 0);
    if (plan.kind !== "fit") throw Error("Expected a full loop");
    expect(plan.region.start).toBe(3 * step);
    expect(Math.abs(loopDurationSeconds(plan.region) - 12 * step)).toBeLessThan(1 / SAMPLE_RATE);
  });

  it("keeps second controls for all projects and only shows bar controls for music", () => {
    const html = (bpm?: number) => renderToStaticMarkup(createElement(ProjectTools, {
      project: { ...makeProject("bars"), bpm, duration: 8, loopRegion: { start: 0, end: 8, crossfade: 0.25 } },
      cue: 0, onChange: () => {}, onLoop: () => {}, onSeam: () => {}, busy: false, barSnap: true,
    }));
    const music = html(120);
    expect(music).toContain(t("range.firstBar"));
    expect(music).toContain(t("range.cycleBars"));
    expect(music).toContain(t("range.applyWithoutOverlap"));
    expect(music).toContain(t("pro.loopStart"));
    const sound = html();
    expect(sound).not.toContain(t("range.firstBar"));
    expect(sound).toContain(t("pro.loopStart"));
  });
});

describe("waveform loop handles", () => {
  const loop = { start: 2, end: 10.25, crossfade: 0.25 };
  it("snaps the start and the audible end on the same grid without changing the overlap", () => {
    expect(moveLoopEdge(loop, "start", 3.89, 14, 120)).toEqual({ ...loop, start: 4 });
    expect(moveLoopEdge(loop, "end", 8.1, 14, 120)).toEqual({ ...loop, end: 8.25 });
    expect(moveLoopEdge(loop, "end", 15, 14, 120)).toEqual({ ...loop, end: 12.25 });
    expect(moveLoopEdge(loop, "start", 14, 14, 120)).toEqual({ ...loop, start: 8 });
  });

  it("walks to the adjacent boundary from off-grid positions and respects both limits", () => {
    const offset = { ...loop, start: 3.8, end: 8.4 };
    expect(moveLoopEdge(offset, "start", 3.79, 15, 120, -1).start).toBe(2);
    expect(moveLoopEdge(offset, "end", 8.41, 15, 120, 1).end).toBe(10.25);
    expect(moveLoopEdge(loop, "end", 10.26, 10.45, 120, 1)).toEqual(loop);
    const tiny = { start: 0.1, end: 0.5, crossfade: 0.1 };
    expect(moveLoopEdge(tiny, "end", 0.55, 0.7, 120)).toEqual(tiny);
  });

  it("preserves free millisecond edits when bypassing the grid or editing sound effects", () => {
    expect(moveLoopEdge(loop, "start", 3.1234, 14).start).toBe(3.123);
    expect(moveLoopEdge(loop, "end", 8.1149, 14).end).toBe(8.115);
  });
});
