import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import JSZip from "jszip";
import {
  audioResult,
  DEFAULT_EXPORT,
  exportWav,
  parseExportSettings,
  prepareExport,
} from "../src/exportAudio";
import { codecArguments, encodeAudio } from "../src/encodeAudio";
import { exportFilename, packExportPair } from "../src/exportPair";
import { makeProject } from "../src/model";
const require = createRequire(import.meta.url);
let core: any;
beforeAll(async () => {
  vi.stubGlobal("self", { location: { href: "file:///core.js" } });
  core = await require("@ffmpeg/core")({
    wasmBinary: readFileSync(require.resolve("@ffmpeg/core/wasm")),
    locateFile: (p: string) => p,
  });
}, 30000);
afterAll(() => vi.unstubAllGlobals());
it("keeps older preferences compatible and rejects unknown formats", () => {
  expect(parseExportSettings({ sampleRate: 22050 }).format).toBe("wav");
  expect(parseExportSettings({ format: "exe" }).format).toBe("wav");
  expect(parseExportSettings({ format: "flac" }).format).toBe("flac");
});
it("exports WAV without loading the browser encoder", async () => {
  const result = audioResult(
    new Float32Array(100),
    new Float32Array(100),
    48000,
  );
  expect(await encodeAudio(result, DEFAULT_EXPORT)).toEqual(
    new Uint8Array(exportWav(result, false)),
  );
});
describe.each(["ogg", "mp3", "flac"] as const)(
  "%s real codec roundtrip",
  (format) => {
    it("keeps each encoded range byte-for-byte in the two-file ZIP", async () => {
      const project = {
        ...makeProject("Theme"), duration: 0.5,
        loopRegion: { start: 0, end: 0.22, crossfade: 0.02 },
      };
      const settings = { ...DEFAULT_EXPORT, format };
      const samples = Float32Array.from({ length: 24000 }, (_, i) => 0.25 * Math.sin(i * 0.05));
      const source = audioResult(samples, samples, 48000);
      const expected = new Map<string, Uint8Array>();
      const pair = await packExportPair(project, settings, async (p, range) => {
        const audio = prepareExport(source, range, p.loopRegion);
        const name = exportFilename(p, range);
        core.FS.writeFile("pair.wav", new Uint8Array(exportWav(audio, range.mono)));
        try {
          expect(core.exec("-i", "pair.wav", ...codecArguments(format), name)).toBe(0);
          const bytes = core.FS.readFile(name);
          expected.set(name, bytes);
          return { bytes };
        } finally {
          core.FS.unlink("pair.wav");
          core.FS.unlink(name);
          core.reset();
        }
      });
      const zip = await JSZip.loadAsync(pair.bytes, { checkCRC32: true });
      expect(Object.keys(zip.files).sort()).toEqual([`Theme_full.${format}`, `Theme_loop.${format}`]);
      for (const [name, data] of expected)
        expect(await zip.file(name)!.async("uint8array")).toEqual(data);
    });

    for (const sampleRate of [22050, 44100, 48000])
      for (const mono of [true, false]) {
        it(`${sampleRate} Hz ${mono ? "mono" : "stereo"}`, () => {
          const left = Float32Array.from(
            { length: Math.round(sampleRate * 0.2) },
            (_, i) => 0.3 * Math.sin((i * 440 * 2 * Math.PI) / sampleRate),
          );
          const right = left.map((v) => v * 0.5);
          const wav = new Uint8Array(
            exportWav(audioResult(left, right, sampleRate), mono),
          );
          core.FS.writeFile("input.wav", wav);
          try {
            expect(
              core.exec(
                "-i",
                "input.wav",
                ...codecArguments(format),
                `out.${format}`,
              ),
            ).toBe(0);
            const encoded = core.FS.readFile(`out.${format}`);
            expect(
              new TextDecoder().decode(
                encoded.slice(0, format === "mp3" ? 3 : 4),
              ),
            ).toBe({ ogg: "OggS", mp3: "ID3", flac: "fLaC" }[format]);
            core.reset();
            expect(
              core.exec("-i", `out.${format}`, "-f", "s16le", "decoded.raw"),
            ).toBe(0);
            const decoded = core.FS.readFile("decoded.raw");
            // Vorbis decoders may expose the final codec block padding.
            const decodedFrames = decoded.length / ((mono ? 1 : 2) * 2);
            if (format === "ogg")
              expect(Math.abs(decodedFrames - left.length)).toBeLessThanOrEqual(
                1024,
              );
            else expect(decodedFrames).toBe(left.length);
            if (format === "flac") expect(decoded).toEqual(wav.slice(44));
          } finally {
            for (const file of ["input.wav", `out.${format}`, "decoded.raw"]) {
              try {
                core.FS.unlink(file);
              } catch {}
            }
            core.reset();
          }
        });
      }
  },
);
