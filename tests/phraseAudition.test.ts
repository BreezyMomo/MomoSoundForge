import { describe, expect, it } from "vitest";
import { emptyScore } from "../src/instruments";
import { makeLayer } from "../src/model";
import { phraseAtCue, phraseTimes } from "../src/phraseAudition";

const note = { id: "a", instrumentId: "flute", midi: 60, velocity: 85, articulation: "normal", start: 2, duration: 1 };
const score = { ...emptyScore(), bpm: 120, notes: [note, { ...note, id: "b", instrumentId: "bell", start: 19 }] };
const layer = { ...makeLayer({ type: "instrument", duration: 12, score }), start: 4, sourceStart: 0, sourceEnd: 12, duration: 12 };

describe("instrument selection with the current phrase", () => {
  it("matches the grid bar at the playhead, or seeks the closest phrase of this voice", () => {
    expect(phraseAtCue(layer, 11, "bell")).toEqual({ start: 12, cycleOffset: 0 });
    expect(phraseAtCue(layer, 11, "flute")).toEqual({ start: 0, cycleOffset: 0 });
    expect(phraseAtCue(layer, null, "bell")?.start).toBe(16);
    expect(phraseAtCue(layer, 4, "drum")).toBeUndefined();
    expect(phraseAtCue({ ...layer, duration: 3 }, 5, "bell")).toBeUndefined();
  });
  it("limits a reversed, stretched and trimmed preview to its current pass", () => {
    const repeated = { ...layer, sourceStart: 0.5, sourceEnd: 3.5, loop: true, speed: 2, reverse: true };
    const phrase = phraseAtCue(repeated, 6.4, "flute")!;
    expect(phrase).toEqual({ start: 0, cycleOffset: 1.5 });
    expect(phraseTimes(repeated, phrase)).toEqual({ start: 5.5, end: 7 });
    expect(phraseAtCue({ ...repeated, duration: 1.6 }, 5.55, "flute")?.cycleOffset).toBe(0);
  });
});
