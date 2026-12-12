import { describe, expect, it } from "vitest";
import { emptyScore } from "../src/instruments";
import { makeLayer } from "../src/model";
import {
  nearestTrackOnset,
  gridBarNumber,
  placedSpan,
  trackBeatWindows,
} from "../src/trackGridTime";

const track = {
  ...makeLayer({ type: "instrument", duration: 4, score: emptyScore() }),
  start: 1,
  duration: 1,
  sourceStart: 1,
  sourceEnd: 3,
  speed: 2,
};

describe("instrument grid on the arrangement ruler", () => {
  it("labels late entrances by the arrangement bar, keeping local bars for unaligned or reversed grids", () => {
    const window = { origin: 16, secondsPerBeat: 0.5, cycle: 0, low: 0, high: 32 };
    expect(gridBarNumber(window, 24, 120)).toBe(15);
    expect(gridBarNumber(window, 27.5, 120)).toBe(15);
    expect(gridBarNumber(window, 24, 90)).toBe(7);
    expect(gridBarNumber({ ...window, origin: 16.5 }, 24, 120)).toBe(7);
    expect(gridBarNumber({ ...window, secondsPerBeat: -0.5 }, 24, 120)).toBe(7);
  });
  it("snaps in arrangement seconds to a neighbouring part on a different beat grid", () => {
    const score = {
      ...emptyScore(),
      bpm: 90,
      notes: [
        {
          id: "a",
          instrumentId: "i",
          start: 3,
          duration: 0.5,
          midi: 60,
          velocity: 90,
          articulation: "normal",
        },
      ],
    };
    const other = { ...track, start: 0.12, player: { ...track.player, score } };
    expect(
      nearestTrackOnset([{ layer: other, offset: 2 }], 2.61, 0.03, 8),
    ).toBeCloseTo(2.62);
    expect(
      nearestTrackOnset([{ layer: other, offset: 2 }], 2.74, 0.03, 8),
    ).toBeUndefined();
    expect(
      nearestTrackOnset([{ layer: other, offset: 2, audible: { start: 2.63, end: 3 } }], 2.61, 0.03, 8),
    ).toBeUndefined();
  });
  it("places a trimmed note using the group offset, track start and speed", () => {
    const [pass] = trackBeatWindows(track, 3, 0, 12, 0.01);
    expect(placedSpan(pass, 3, 1)).toEqual({ left: 4.25, width: 0.25 });
    expect(placedSpan(pass, 0, 1)).toBeNull();
    expect(placedSpan(pass, 5, 4)).toEqual({ left: 4.75, width: 0.25 });
  });
  it("clips partial notes and projects each reverse repeat to its own seconds", () => {
    const passes = trackBeatWindows(
      { ...track, reverse: true, loop: true, duration: 2.5 },
      3,
      4.4,
      6.5,
      0.01,
    );
    expect(passes.map((p) => p.cycle)).toEqual([0, 1, 2]);
    expect(placedSpan(passes[0], 3, 1)).toEqual({ left: 4.5, width: 0.25 });
    expect(placedSpan(passes[1], 3, 1)).toEqual({ left: 5.5, width: 0.25 });
    expect(placedSpan(passes[2], 3, 1)).toBeNull();
  });
  it("draws writable space past an untrimmed score up to the shared ruler boundary", () => {
    const [pass] = trackBeatWindows(
      { ...track, sourceStart: 0, sourceEnd: 4, speed: 1, duration: 4 },
      0,
      0,
      8,
      0.01,
    );
    expect(placedSpan(pass, 10, 1)).toEqual({ left: 6, width: 0.5 });
    expect(placedSpan(pass, 14, 1)).toBeNull();
  });
});
