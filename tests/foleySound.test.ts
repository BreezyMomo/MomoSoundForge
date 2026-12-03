import { describe, expect, it } from "vitest";
import { createTrack } from "../src/createTrack";
import { encodeWav, renderProject } from "../src/engine";
import { FOLEY_SCENES, foleyRate, type FoleyParameters } from "../src/foleyParameters";
import { followSourceLength, makeProject, patchLayer, withLayerValue } from "../src/model";
import { packProject, unpackProject } from "../src/resourcePackage";

describe("foley players", () => {
  for (const type of FOLEY_SCENES) {
    it(`${type} follows its natural duration and preserves the edited sound on reopen`, async () => {
      const { root } = createTrack({ ...makeProject("Foley"), duration: 0.1 }, [], type, "Foley");
      const before = root.inputs[0];
      const foley: FoleyParameters = type === "rulerPluck"
        ? { overhangMm: 180, deflectionMm: 6 }
        : { speed: 0.5, pressure: 85 };
      const after = withLayerValue(before, "foley", foley);
      expect(after.duration).toBeGreaterThan(before.duration);
      expect(after.duration).toBe(after.player.duration);
      const edited = { ...root, duration: followSourceLength(root, before, after), inputs: [after] };
      const reopened = await unpackProject(await packProject(edited));
      expect(reopened.inputs[0].player.foley).toEqual(foley);
      expect(reopened.assets).toEqual({});
      const output = renderProject(edited);
      expect(output.left.length).toBe(Math.round(after.duration * output.sampleRate));
      expect(output.left.some(value => Math.abs(value) > 0.05)).toBe(true);
      expect(output.left.every(Number.isFinite)).toBe(true);
      expect(new Uint8Array(encodeWav(renderProject(reopened)))).toEqual(new Uint8Array(encodeWav(output)));
      const nativeRender = renderProject(edited, foleyRate).left;
      const changedSeed = patchLayer(after, { player: { noiseSeed: 1731 } });
      const variation = renderProject({ ...edited, inputs: [changedSeed] }, foleyRate).left;
      expect(variation.some((value, i) => value !== nativeRender[i])).toBe(true);
    });
  }

  it("rejects out-of-range parameters and preserves a manually cropped clip on edit", () => {
    const layer = createTrack(makeProject("Foley"), [], "rulerPluck", "Ruler").root.inputs[0];
    expect(() => withLayerValue(layer, "foley", { overhangMm: 181, deflectionMm: 4 })).toThrow();
    expect(() => withLayerValue(layer, "foley", { speed: 1, pressure: 60 })).toThrow();
    const cropped = withLayerValue(layer, "sourceEnd", 0.24);
    const changed = withLayerValue(cropped, "foley", { overhangMm: 180, deflectionMm: 4 });
    expect(changed.sourceEnd).toBe(cropped.sourceEnd);
    expect(changed.duration).toBe(cropped.duration);
    expect(changed.player.duration).toBeGreaterThan(cropped.player.duration);
  });
});
