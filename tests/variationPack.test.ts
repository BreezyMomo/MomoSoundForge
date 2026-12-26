import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";
import { generateVariants } from "../src/aiCapabilities";
import { encodeAudio } from "../src/encodeAudio";
import { renderProject } from "../src/engine";
import { DEFAULT_EXPORT, renderExport, type ExportSettings } from "../src/exportAudio";
import { encodeSamples, makeLayer, makeProject, type Project } from "../src/model";
import { prepareProjectSamples } from "../src/prepareSamples";
import { unpackProject } from "../src/resourcePackage";
import { packSelectedVariations } from "../src/variationPack";

function samples() {
  const work = makeProject("Steps");
  work.duration = 0.2;
  for (const [id, frequency] of [["heel", 0.13], ["toe", 0.29]] as const) {
    const pcm = Float32Array.from({ length: 960 }, (_, i) => Math.sin(i * frequency) * 0.2);
    work.assets[id] = { id, name: id, sampleRate: 8000, channels: [encodeSamples(pcm)] };
    work.inputs.push(makeLayer({
      id, type: "sample", assetId: id, name: id, duration: 0.12, frequency: 440, endFrequency: 440,
      muted: id === "toe",
    }));
  }
  return generateVariants(work, { count: 5, seed: 125 });
}

async function encode(project: Project, settings: ExportSettings) {
  const output = await renderExport(project, settings, async p => renderProject(await prepareProjectSamples(p)));
  return { output, bytes: await encodeAudio(output, settings) };
}

describe("selected variation ZIP", () => {
  it("keeps numbers 2 and 5 and reopens each independent project with the complete sample set", async () => {
    const all = samples(), before = structuredClone(all);
    const selected = [2, 5].map(number => ({ number, project: all[number - 1] }));
    const settings = { ...DEFAULT_EXPORT, prefix: "木板/走", sampleRate: 22050, mono: true, tail: 0.05, normalize: true };
    const encoder = vi.fn(encode);
    const blob = await packSelectedVariations(selected, settings, encoder);
    expect(encoder.mock.calls.map(([p]) => p.seed)).toEqual([all[1].seed, all[4].seed]);
    expect(all).toEqual(before);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer(), { checkCRC32: true });
    expect(Object.keys(zip.files).sort()).toEqual([
      "manifest.json", "木板_走_02.soundforge", "木板_走_02.wav", "木板_走_05.soundforge", "木板_走_05.wav",
    ]);
    const manifest = JSON.parse(await zip.file("manifest.json")!.async("string"));
    expect(manifest).toMatchObject({ schema: "momo.soundforge-pack/v1", format: "wav", channels: 1, settings });
    expect(manifest.variations).toHaveLength(2);
    for (const [index, { number, project }] of selected.entries()) {
      const entry = manifest.variations[index];
      expect(entry).toMatchObject({
        file: `木板_走_0${number}.wav`, project: `木板_走_0${number}.soundforge`,
        sampleRate: 22050, seed: project.seed,
      });
      const packed = await zip.file(entry.project)!.async("uint8array");
      const document = await JSZip.loadAsync(packed, { checkCRC32: true });
      expect(Object.keys(document.files).filter(k => k.endsWith(".pcm.gz"))).toHaveLength(2);
      const reopened = await unpackProject(packed);
      expect(reopened.name).toBe(project.name);
      expect(reopened.seed).toBe(project.seed);
      const wav = await zip.file(entry.file)!.async("uint8array");
      const header = new DataView(wav.buffer, wav.byteOffset, wav.length);
      expect(header.getUint16(22, true)).toBe(1);
      expect(header.getUint32(24, true)).toBe(entry.sampleRate);
      expect(header.getUint32(40, true) / (entry.sampleRate * 2)).toBe(entry.duration);
      expect(Buffer.from((await encode(reopened, settings)).bytes)).toEqual(Buffer.from(wav));
      // The muted layer must remain available after an offline reopen too.
      const prepared = await prepareProjectSamples(reopened);
      const original = structuredClone(project);
      prepared.inputs[1].muted = original.inputs[1].muted = false;
      expect(renderProject(prepared, 8000).left).toEqual(renderProject(original, 8000).left);
    }
  });

  it("uses the project name when no prefix is supplied and rejects an empty or ambiguous selection", async () => {
    const project = samples()[2], item = { project, number: 3 };
    project.name = "metal/hit";
    const encoder = vi.fn(encode);
    for (const invalid of [[], [item, item], [{ project, number: 0 }], [{ project, number: 6 }]])
      await expect(packSelectedVariations(invalid, DEFAULT_EXPORT, encoder)).rejects.toThrow("error.project");
    expect(encoder).not.toHaveBeenCalled();
    const archive = await packSelectedVariations([item], DEFAULT_EXPORT, encoder);
    const zip = await JSZip.loadAsync(await archive.arrayBuffer());
    expect(Object.keys(zip.files).sort()).toEqual(["manifest.json", "metal_hit_03.soundforge", "metal_hit_03.wav"]);
  });

  it("does not return an incomplete archive if an encoder fails or returns no bytes", async () => {
    const [one, two] = samples();
    const selected = [{ number: 1, project: one }, { number: 2, project: two }];
    const encoder = vi.fn(encode).mockImplementationOnce(encode).mockRejectedValueOnce(Error("error.encode"));
    await expect(packSelectedVariations(selected, DEFAULT_EXPORT, encoder)).rejects.toThrow("error.encode");
    await expect(packSelectedVariations(selected, DEFAULT_EXPORT, async () => ({
      bytes: new Uint8Array(), output: { sampleRate: 48000, left: new Float32Array() },
    }))).rejects.toThrow("error.encode");
  });
});
