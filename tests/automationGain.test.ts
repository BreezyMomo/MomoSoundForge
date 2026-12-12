import { describe, expect, it } from "vitest";
import { curveValue, PARAMS, type Automation } from "../src/advanced";
import { gainCurvePeak, gainScaleLimit, scaleGainCurve } from "../src/automationGain";
import { encodeWav, renderProject } from "../src/engine";
import { makeLayer, makeProject, withLayerValue } from "../src/model";
import { editNode } from "../src/nodeTree";
import { packProject, unpackProject } from "../src/resourcePackage";

const envelope = (): Automation => ({
  gain: [
    { time: 0, value: 1 }, { time: 0.965, value: 1 },
    { time: 0.982, value: 0.46 }, { time: 1, value: 0 },
  ],
  pan: [{ time: 0, value: -0.2 }, { time: 1, value: 0.2 }],
  cutoff: [{ time: 0, value: 16000 }],
});

describe("proportional volume changes on an automated track", () => {
  it("turns down both the sustained section and the fade without redrawing its points", () => {
    const source = envelope();
    const next = scaleGainCurve(source, 90);
    expect(source).toEqual(envelope());
    expect(next.gain!.map(p => p.time)).toEqual(source.gain!.map(p => p.time));
    expect(gainCurvePeak(next)).toBe(0.9);
    expect(next.gain![2].value).toBeCloseTo(0.414, 12);
    expect(next.gain![3].value).toBe(0);
    expect(next.pan).toBe(source.pan);
    expect(next.cutoff).toBe(source.cutoff);
    for (const time of [0, 0.5, 0.97, 0.995, 1]) {
      expect(curveValue(next.gain, time, 0)).toBeCloseTo(curveValue(source.gain, time, 0) * 0.9, 12);
    }
  });

  it("limits the entire adjustment by the highest point, including peaks in the middle", () => {
    const source = { gain: [{ time: 0, value: 0.7 }, { time: 0.5, value: 1.4 }, { time: 1, value: 0 }] };
    expect(gainScaleLimit(source)).toBeCloseTo(107.142857);
    const next = scaleGainCurve(source, 150);
    expect(gainCurvePeak(next)).toBe(PARAMS.gain[1]);
    expect(next.gain![0].value).toBe(0.75);
    expect(next.gain![2].value).toBe(0);
    expect(scaleGainCurve(next, 110)).toBe(next);
  });

  it("keeps silence and invalid or neutral edits out of the undo history", () => {
    const source = envelope();
    for (const percent of [NaN, -10, Infinity, 0, 100]) expect(scaleGainCurve(source, percent)).toBe(source);
    for (const empty of [{}, { gain: [] }, { gain: [{ time: 0, value: 0 }] }]) {
      expect(gainCurvePeak(empty)).toBe(0);
      expect(gainScaleLimit(empty)).toBe(100);
      expect(scaleGainCurve(empty, 50)).toBe(empty);
    }
  });

  it("uses the same patch in the inspector and timeline, and survives save, reopen and WAV export", async () => {
    const source = envelope();
    const track = makeLayer({ id: "track", name: "Guitar", automation: source, gain: 0.26 });
    const project = { ...makeProject("music"), duration: 0.5, master: 0.3, inputs: [track] };
    const automation = scaleGainCurve(source, 90);
    const edited = editNode(project, { id: track.id, path: [] }, { automation });
    expect(edited.inputs[0]).toEqual(withLayerValue(track, "automation", automation));
    expect(edited.inputs[0].gain).toBe(0.26);
    expect(project.inputs[0].automation).toEqual(envelope());
    const saved = await unpackProject(await packProject(edited));
    expect(saved.inputs[0].automation).toEqual(automation);
    const original = renderProject(project, 8000);
    const result = renderProject(edited, 8000);
    expect(original.rms).toBeGreaterThan(0);
    expect(result.rms / original.rms).toBeCloseTo(0.9, 6);
    expect(new Uint8Array(encodeWav(renderProject(saved, 8000)))).toEqual(new Uint8Array(encodeWav(result)));
  });
});
