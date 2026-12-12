import { describe, it, expect } from "vitest";
import { adjustLoopBoundary, exportPreviewId, isExportPreview, parameterPreviewId, playbackPosition, shouldLoopPlayback, timeAtPointer } from "../src/playback";
describe("playback position and seeking", () => {
  it("loops the finished loop and plays the full export once, independently of the transport", () => {
    for (const loop of [false, true]) {
      expect(shouldLoopPlayback(exportPreviewId(true), loop)).toBe(true);
      expect(shouldLoopPlayback(exportPreviewId(false), loop)).toBe(false);
      expect(isExportPreview(exportPreviewId(loop))).toBe(true);
    }
    expect(isExportPreview("main")).toBe(false);
    expect(isExportPreview(null)).toBe(false);
  });
  it("plays notes and instrument comparisons once with either work loop setting", () => {
    for (const enabled of [false, true]) {
      expect(shouldLoopPlayback("main", enabled)).toBe(enabled);
      expect(shouldLoopPlayback(parameterPreviewId, enabled)).toBe(false);
      expect(shouldLoopPlayback("note-1", enabled)).toBe(false);
      expect(shouldLoopPlayback("phrase-preview-flute", enabled)).toBe(false);
      expect(shouldLoopPlayback("resource-preview-custom", enabled)).toBe(false);
      expect(shouldLoopPlayback("loop-region", enabled)).toBe(true);
      expect(shouldLoopPlayback("loop-seam", enabled)).toBe(true);
    }
  });
  it("constrains loop edges without crossing and keeps millisecond precision", () => {
    const region = { start: 2, end: 5 };
    expect(adjustLoopBoundary(region, "start", -1, 10)).toEqual({ start: 0, end: 5 });
    expect(adjustLoopBoundary(region, "start", 9, 10)).toEqual({ start: 4.99, end: 5 });
    expect(adjustLoopBoundary(region, "end", 0, 10)).toEqual({ start: 2, end: 2.01 });
    expect(adjustLoopBoundary(region, "end", 15, 10)).toEqual({ start: 2, end: 10 });
    expect(adjustLoopBoundary(region, "end", 6.1236, 10).end).toBe(6.124);
    expect(region).toEqual({ start: 2, end: 5 });
  });
  it("tracks playback from the selected offset and clamps at the end", () => {
    expect(playbackPosition(0.2, 0.3, 1, false)).toBe(0.5);
    expect(playbackPosition(2, 0.3, 1, false)).toBe(1);
    expect(playbackPosition(-1, 0.3, 1, false)).toBe(0.3);
  });
  it("wraps over the full project when looping from a nonzero position", () => {
    expect(playbackPosition(0.5, 0.75, 1, true)).toBe(0.25);
    expect(playbackPosition(3.5, 0.75, 1, true)).toBe(0.25);
    expect(playbackPosition(1, 0, 0, true)).toBe(0);
  });
  it("maps pointer positions to milliseconds and clamps both ends", () => {
    expect(timeAtPointer(250, 100, 400, 2)).toBe(0.75);
    expect(timeAtPointer(99, 100, 400, 2)).toBe(0);
    expect(timeAtPointer(900, 100, 400, 2)).toBe(2);
    expect(timeAtPointer(900, 100, 400, 0.1236)).toBe(0.1236);
    expect(timeAtPointer(250, 100, 0, 2)).toBe(0);
  });
  it("wraps within a nonzero loop range while retaining project time", () => {
    const region = { start: 2, end: 5 };
    expect(playbackPosition(0.5, 3, 10, true, region)).toBe(3.5);
    expect(playbackPosition(2, 3, 10, true, region)).toBe(2);
    expect(playbackPosition(9.5, 3, 10, true, region)).toBe(3.5);
    expect(playbackPosition(2, 3, 10, false, region)).toBe(5);
  });
});
