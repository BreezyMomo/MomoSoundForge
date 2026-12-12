import { describe, expect, it } from "vitest";
import { burstPreview, canBurstPreview, trialChanges, trialPlayback } from "../src/SynthAudition";
import { audioResult } from "../src/exportAudio";
import { applyLibraryTrial, trialParameters, type LibraryTrial } from "../src/libraryAudition";
import { nativeEffectPresets } from "../src/nativeEffectPresets";
import { resourceFromDefinition, resourceFromProject, resourceProject } from "../src/soundResources";
import { BASIC_SYNTH } from "../src/synthesizers";
import { t } from "../src/i18n";

describe("resource audition comparison", () => {
  const trial: LibraryTrial = { kind: "parameters", values: { frequency: 555 } };

  it("lets the user stop an automatic preview or switch to the original without resetting the trial", () => {
    const auto = trialPlayback("resource-preview-trial-auto-adjusted-1", trial);
    expect(auto.auto).toBe(true);
    expect(auto.action("adjusted")).toEqual({ type: "stop" });
    expect(auto.action("original")).toEqual({ type: "play", trial: undefined });
    const original = trialPlayback("resource-preview-trial-original-2", trial);
    expect(original.auto).toBe(false);
    expect(original.action("original")).toEqual({ type: "stop" });
    expect(original.action("adjusted")).toEqual({ type: "play", trial });
    expect(trialPlayback("resource-preview-trial-adjusted-3", trial).action("adjusted")).toEqual({ type: "stop" });
    expect(trialPlayback(null, trial).action("adjusted")).toEqual({ type: "play", trial });
  });

  it("only offers the original before a change or after reset", () => {
    const initial = trialPlayback("resource-preview-card");
    expect(initial.action("adjusted")).toEqual({ type: "disabled" });
    expect(initial.action("original")).toEqual({ type: "play", trial: undefined });
    const reset = trialPlayback("resource-preview-trial-auto-original-5");
    expect(reset.action("original")).toEqual({ type: "stop" });
    expect(reset.action("adjusted")).toEqual({ type: "disabled" });
  });

  it("reports the before and after values without changing the source for subsequent previews", () => {
    const resource = resourceFromDefinition(BASIC_SYNTH);
    const controls = trialParameters(resource);
    const initial = resourceProject(resource).inputs[0].player.frequency;
    expect(trialChanges(trial, controls)).toEqual([t("prop.frequency") + " " + initial + " → 555"]);
    expect(resourceProject(applyLibraryTrial(resource, trial)).inputs[0].player.frequency).toBe(555);
    expect(resourceProject(resource).inputs[0].player.frequency).toBe(initial);
    expect(trialChanges(undefined, controls)).toEqual([]);
  });

  it("only shows changed native effect settings", () => {
    const ruler = nativeEffectPresets.find(p => p.type === "rulerPluck")!.load("Ruler");
    const original = resourceProject(ruler).inputs[0].player;
    const changed: LibraryTrial = {
      kind: "native", settings: { foley: { overhangMm: 180, deflectionMm: 4 } },
    };
    expect(trialChanges(changed, [], original)).toEqual([t("foley.overhang") + " 107 → 180"]);
    expect(original.foley).toEqual({ overhangMm: 107, deflectionMm: 4 });
  });
});

describe("short effect burst preview", () => {
  it("offers three hits for short sounds but excludes long or looping projects", () => {
    const preset = nativeEffectPresets.find(p => p.type === "rulerPluck")!.load("Ruler");
    const project = resourceProject(preset);
    expect(canBurstPreview(preset)).toBe(true);
    expect(canBurstPreview(resourceFromDefinition(BASIC_SYNTH))).toBe(true);
    expect(canBurstPreview(resourceFromProject({ ...project, duration: 35 }))).toBe(false);
    expect(canBurstPreview(resourceFromProject({
      ...project, loopRegion: { start: 0, end: project.duration, crossfade: 0 },
    }))).toBe(false);
  });

  it("stacks the same stereo samples at 0, 200 and 400 ms and leaves the export intact", () => {
    const original = audioResult(new Float32Array([0.5]), new Float32Array([-0.25]), 10);
    const burst = burstPreview(original);
    expect(Array.from(burst.left)).toEqual([0.5, 0, 0.5, 0, 0.5]);
    expect(Array.from(burst.right)).toEqual([-0.25, 0, -0.25, 0, -0.25]);
    expect(burst.gainReduction).toBe(1);
    expect(Array.from(original.left)).toEqual([0.5]);
    expect(Array.from(original.right)).toEqual([-0.25]);
  });

  it("attenuates both channels together only when overlapping tails would overload", () => {
    const left = new Float32Array(5).fill(0.5);
    const right = new Float32Array(5).fill(-0.25);
    const burst = burstPreview(audioResult(left, right, 10));
    expect(burst.sourcePeak).toBe(1.5);
    expect(burst.peak).toBeCloseTo(0.98);
    expect(burst.left[4]).toBeCloseTo(0.98);
    expect(burst.right[4]).toBeCloseTo(-0.49);
    expect(burst.left[0]).toBeCloseTo(0.98 / 3);
    expect(left[0]).toBe(0.5);
    const long = audioResult(new Float32Array(100), new Float32Array(100), 10);
    expect(burstPreview(long)).toBe(long);
  });

  it("uses current adjustments and stops an active burst on a second click", () => {
    const trial: LibraryTrial = { kind: "parameters", values: { frequency: 555 } };
    expect(trialPlayback(null, trial).action("burst")).toEqual({ type: "play", trial });
    const active = trialPlayback("resource-preview-trial-burst-4", trial);
    expect(active.action("burst")).toEqual({ type: "stop" });
    expect(active.action("adjusted")).toEqual({ type: "play", trial });
  });
});
