import { describe, expect, it } from "vitest";
import { assertRenderBudget, renderProject } from "../src/engine";
import { emptyScore } from "../src/instruments";
import { makeComposition, makeLayer, makeProject } from "../src/model";
import { setProjectTempo } from "../src/projectTempo";

describe("render planning and memory", () => {
  it("fits a six-track, sixteen-bar arrangement at nearby tempos and still caps slower renders", () => {
    const work = {
      ...makeProject("Six tracks"),
      bpm: 120,
      duration: 35,
      inputs: [34.84, 24.84, 34.01, 33.36, 32.37, 11.34].map((duration, i) =>
        makeLayer({
          id: "part-" + i, type: "instrument", score: { ...emptyScore(), bpm: 120 },
          start: [0, 6, 0, 0, 0, 16][i], duration,
        }),
      ),
    };
    for (const bpm of [110, 115, 116, 120]) {
      expect(() => assertRenderBudget(setProjectTempo(work, bpm), 48000)).not.toThrow();
    }
    const slow = setProjectTempo(work, 40);
    expect(() => assertRenderBudget(slow)).toThrow("error.renderBudget");
    expect(() => renderProject(slow)).toThrow("error.renderBudget");
  });

  it("charges for long looped reads and nested audio even when the outer work is short", () => {
    const p = makeProject("Short work");
    const loop = { ...makeLayer({ duration: 0.1 }), duration: 1000, loop: true };
    const group = makeComposition({ ...p, duration: 800 });
    for (const layer of [loop, { ...group, duration: 0.1, muted: true }]) {
      const work = { ...p, inputs: [layer] };
      expect(() => assertRenderBudget(work)).toThrow("error.renderBudget");
      expect(() => renderProject(work)).toThrow("error.renderBudget");
    }
  });

  it("keeps a single waveform per use, including nested and muted layers", () => {
    const p = makeProject("Waveforms");
    const voice = makeLayer({ id: "voice" });
    const group = makeComposition({ ...p, inputs: [voice] }, { id: "group", muted: true });
    const result = renderProject({ ...p, inputs: [group] }, 4000);
    expect(result.peak).toBe(0);
    for (const path of [["group"], ["group", "voice"]]) {
      const key = JSON.stringify(path);
      expect(result.inputs[key].some(sample => sample !== 0)).toBe(true);
      expect(result.inputs[key]).toBe(result.processedLayers![key]);
    }
    expect(result.inputs.group).toBe(result.inputs[JSON.stringify(["group"])]);
  });
});
