import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";
import { encodeAudio } from "../src/encodeAudio";
import { audioResult, DEFAULT_EXPORT, EXPORT_FORMATS, prepareExport } from "../src/exportAudio";
import { exportFilename, exportPairFilename, packExportPair } from "../src/exportPair";
import { makeProject } from "../src/model";

const project = {
  ...makeProject("晴天小跑"),
  duration: 0.5,
  loopRegion: { start: 0.05, end: 0.275, crossfade: 0.025 },
};

describe("full and loop downloads", () => {
  it.each(EXPORT_FORMATS)("previews the actual %s filename for each range", format => {
    const settings = { ...DEFAULT_EXPORT, format };
    expect(exportFilename(project, settings)).toBe(`晴天小跑_full.${format}`);
    expect(exportFilename(project, { ...settings, loopOnly: true })).toBe(`晴天小跑_loop.${format}`);
    expect(exportFilename({ name: "Clip" }, { ...settings, loopOnly: true })).toBe(`Clip_01.${format}`);
    expect(exportFilename(project, { ...settings, prefix: "Stage/1: Boss?" })).toBe(`Stage_1_ Boss__full.${format}`);
  });

  it("packages just the two WAVs with the requested channel count, rate and per-range processing", async () => {
    const settings = {
      ...DEFAULT_EXPORT, prefix: "关卡/1", loopOnly: true,
      mono: true, sampleRate: 44100, tail: 0.1, normalize: true, preserveTail: true,
    };
    const samples = new Float32Array(24000).fill(0.2);
    const source = audioResult(samples, samples, 48000);
    const order: boolean[] = [];
    const { bytes, filename } = await packExportPair(project, settings, async (p, range) => {
      expect(p).toBe(project);
      expect(range).toEqual({ ...settings, loopOnly: range.loopOnly });
      order.push(range.loopOnly);
      const output = prepareExport(source, range, p.loopRegion);
      return { bytes: await encodeAudio(output, range) };
    });
    expect(order).toEqual([true, false]);
    expect(settings.loopOnly).toBe(true);
    expect(filename).toBe(exportPairFilename(project, settings));
    expect(filename).toBe("关卡_1_full_loop.zip");
    const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
    expect(Object.keys(zip.files).sort()).toEqual(["关卡_1_full.wav", "关卡_1_loop.wav"]);
    for (const loopOnly of [false, true]) {
      const name = exportFilename(project, { ...settings, loopOnly });
      const wav = new DataView(await zip.file(name)!.async("arraybuffer"));
      expect(wav.getUint16(22, true)).toBe(1);
      expect(wav.getUint32(24, true)).toBe(44100);
      expect(wav.getUint32(40, true) / 2).toBe((loopOnly ? 0.2 : 0.6) * 44100);
    }
  });

  it("rejects a missing loop before encoding and never returns a partial archive", async () => {
    const encode = vi.fn(async () => ({ bytes: new Uint8Array([1]) }));
    await expect(packExportPair({ ...project, loopRegion: undefined }, DEFAULT_EXPORT, encode))
      .rejects.toThrow("error.project");
    expect(encode).not.toHaveBeenCalled();
    encode.mockResolvedValueOnce({ bytes: new Uint8Array([1]) }).mockRejectedValueOnce(Error("error.encode"));
    await expect(packExportPair(project, DEFAULT_EXPORT, encode)).rejects.toThrow("error.encode");
    expect(encode).toHaveBeenCalledTimes(2);
    encode.mockResolvedValueOnce({ bytes: new Uint8Array() });
    await expect(packExportPair(project, DEFAULT_EXPORT, encode)).rejects.toThrow("error.encode");
    expect(encode).toHaveBeenCalledTimes(3);
  });
});
