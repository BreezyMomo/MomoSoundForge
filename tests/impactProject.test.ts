import { describe, expect, it } from "vitest";
import { renderProject } from "../src/engine";
import { exportWav } from "../src/exportAudio";
import { defaultImpactParameters, renderImpact, setImpactStriker } from "../src/impactPhysical";
import { makeImpactLayer, makeLayer, makeProject, parseProject, withLayerValue } from "../src/model";
import { packProject, unpackProject } from "../src/resourcePackage";
import { generationMethod, resourceFromProject } from "../src/soundResources";

describe("physical impact layers", () => {
  it("creates independent, editable sources and rejects invalid saved parameters", () => {
    const original = makeImpactLayer("Plate");
    const other = makeImpactLayer("Plate copy");
    expect(other.player.impact).toEqual(original.player.impact);
    expect(other.player.impact).not.toBe(original.player.impact);
    const changed = withLayerValue(original, "impact", setImpactStriker(original.player.impact!, "rubber"));
    expect(changed.player.impact?.striker).toBe("rubber");
    expect(original.player.impact?.striker).toBe("metal");

    const project = { ...makeProject("Plate"), inputs: [changed] };
    expect(parseProject(project).inputs[0].player.impact).toEqual(changed.player.impact);
    expect(generationMethod(resourceFromProject(project))).toBe("synth");
    for (const invalid of [undefined, {}, { ...changed.player.impact, material: "paper" },
      { ...changed.player.impact, force: Infinity }, { ...changed.player.impact, thicknessMm: 0 }]) {
      const player = { ...changed.player, impact: invalid };
      expect(() => parseProject({ ...project, inputs: [{ ...changed, player }] })).toThrow();
    }
  });

  it("preserves a cropped hit through the project package, timeline waveform and stereo WAV", async () => {
    const rate = 8000;
    const parameters = { ...defaultImpactParameters(), thicknessMm: 2.5, mounting: "clamped" as const };
    const hit = makeLayer({
      id: "hit", name: "Hammer", type: "impact", impact: parameters, start: 0.025,
      sourceStart: 0.01, sourceEnd: 0.11, duration: 0.1, pan: -1, player: { duration: 0.15 },
    });
    const project = { ...makeProject("Hammer on a plate"), duration: 0.2, inputs: [hit] };
    const restored = await unpackProject(await packProject(project));
    expect(restored.inputs[0]).toMatchObject({ sourceStart: 0.01, sourceEnd: 0.11, player: { type: "impact", impact: parameters } });
    expect(restored.assets).toEqual({});

    const result = renderProject(restored, rate);
    const raw = renderImpact(parameters, rate, hit.player.duration);
    const clip = raw.slice(80, 880);
    expect(result.peak).toBeGreaterThan(0);
    expect(result.processedLayers![JSON.stringify([hit.id])]).toEqual(clip);
    expect(result.left.slice(200, 1000)).toEqual(clip);
    expect(result.right.every(sample => sample === 0)).toBe(true);
    const wav = exportWav(result, false);
    expect(wav).toEqual(exportWav(renderProject(project, rate), false));
    const pcm = new DataView(wav);
    for (let i = 0; i < clip.length; i++) {
      expect(pcm.getInt16(44 + (i + 200) * 4, true)).toBe(Math.round(clip[i] * (clip[i] < 0 ? 32768 : 32767)) || 0);
    }
  });

  it("charges dense, long-ringing plates against the shared project synthesis budget", () => {
    const impact = { ...defaultImpactParameters(), lengthMm: 3000, widthMm: 3000, damping: 0.08 };
    const layers = Array.from({ length: 4 }, () => makeLayer({ type: "impact", impact }));
    expect(() => renderProject({ ...makeProject("Many plates"), duration: 3, inputs: layers }, 48000)).toThrow("error.renderBudget");
  });
});
