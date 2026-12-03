import { describe, expect, it } from "vitest";
import { renderProject } from "../src/engine";
import { applyLibraryTrial, nativeEffectSettings } from "../src/libraryAudition";
import { reusableInput, withLayerValue } from "../src/model";
import { nativeEffectPresets } from "../src/nativeEffectPresets";
import { packResource, unpackResource } from "../src/resourcePackage";
import { generationMethod, resourceProject } from "../src/soundResources";

describe("native sound effects in the library", () => {
  for (const preset of nativeEffectPresets) {
    it(`keeps ${preset.type} as an editable player when reused from a library resource`, async () => {
      const resource = preset.load("Effect");
      expect(generationMethod(resource)).toBe("synth");
      const project = resourceProject(resource);
      const reopened = resourceProject(await unpackResource(await packResource(resource)));
      const { input, assets } = reusableInput(reopened);
      expect(input.player.type).toBe(preset.type);
      expect(input.player).toEqual(project.inputs[0].player);
      expect(input.id).not.toBe(project.inputs[0].id);
      expect(input.duration).toBe(project.duration);
      expect(assets).toEqual({});
      const preview = renderProject(project).left;
      const added = renderProject({ ...project, inputs: [input] }).left;
      expect(preview.some(frame => Math.abs(frame) > 0.01)).toBe(true);
      expect(added.every((frame, i) => frame === preview[i])).toBe(true);
    });
  }

  it("keeps trial parameters local and inserts the same length and sound as the adjusted preview", () => {
    const preset = nativeEffectPresets.find(preset => preset.type === "rulerPluck")!;
    const resource = preset.load("Ruler");
    const original = resourceProject(resource);
    const settings = { overhangMm: 180, deflectionMm: 6 };
    const player = withLayerValue(original.inputs[0], "foley", settings).player;
    const adjusted = resourceProject(applyLibraryTrial(resource, { kind: "native", settings: nativeEffectSettings(player) }));
    const { input } = reusableInput(adjusted);
    expect(input.player.foley).toEqual(settings);
    expect(input.duration).toBeGreaterThan(original.duration);
    expect(input.duration).toBe(adjusted.duration);
    expect(resourceProject(resource).inputs[0].player.foley).toEqual({ overhangMm: 107, deflectionMm: 4 });
    const preview = renderProject(adjusted).left;
    expect(renderProject({ ...adjusted, inputs: [input] }).left.every((frame, i) => frame === preview[i])).toBe(true);
  });
});
