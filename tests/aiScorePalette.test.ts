import { beforeAll, describe, expect, it, vi } from "vitest";
import { bundledEntries } from "../src/bundledLibrary";
import { emptyScore, requiredScoreAssets, scoreIssues, validateScore } from "../src/instruments";
import type { InstrumentDefinition } from "../src/soundDefinitions";
import { cacheScoreSamples, scorePalette, type Palette } from "../src/studio/aiScorePalette";

describe("AI instrument palette", () => {
  let palette: Palette;
  beforeAll(async () => {
    const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    try {
      palette = await scorePalette();
      expect(network).not.toHaveBeenCalled();
    } finally {
      network.mockRestore();
    }
  });

  it("shares only playable ranges and names, keeping definitions and samples on device", () => {
    const brief = JSON.parse(JSON.stringify(palette));
    expect(brief).toEqual({ instruments: palette.instruments.map(({ id, name, low, high, kind }) =>
      ({ id, name, low, high, kind })) });
    const ids = palette.instruments.map(item => item.id);
    expect(ids).toEqual(expect.arrayContaining([
      "keys", "pluck", "pad", "bass", "sc-glide-whistle", "sc-lightweight-synth-piano",
      "sc-steel-string-guitar", "sc-glockenspiel",
    ]));
    expect(ids).not.toContain("sc-electronic-drum-kit");
    expect(palette.resolve("unknown")).toBeUndefined();
  });

  it("maps both velocity extremes at every advertised pitch without reading PCM", () => {
    for (const { id, low, high, kind } of palette.instruments) {
      const { instrument, assets, articulation } = palette.resolve(id)!;
      expect(kind).toBe(instrument.soundFont ? "soundfont" : "synth");
      const notes = [];
      for (let midi = low; midi <= high; midi++) {
        for (const velocity of [1, 127]) {
          notes.push({ id: String(notes.length), instrumentId: instrument.id,
            articulation, midi, velocity, start: 0, duration: 1 });
        }
      }
      const score = { ...emptyScore(), instruments: [instrument], notes };
      validateScore(score, assets);
      expect(scoreIssues(score, assets, 32), id).toEqual([]);
      if (!instrument.soundFont) continue;
      const needed = requiredScoreAssets({ ...score, notes: [notes[0]] }, assets, 0);
      expect(new Set(needed.keys())).toEqual(new Set(instrument.soundFont.sampleAssets));
      for (const [key, frames] of needed) {
        const asset = assets[key];
        expect(asset.channels).toHaveLength(0);
        expect(asset.reference).toMatchObject({ audioId: key, frames });
      }
    }
  });

  it("retains the full preset's sample order when combining voices in a project", async () => {
    for (const { id, kind } of palette.instruments) {
      if (kind !== "soundfont") continue;
      const original = await bundledEntries.find(e => e.id === id)!.load(false);
      const { instrument, assets } = original.payload as InstrumentDefinition;
      const expected = instrument.soundFont!.sampleAssets.map(key => assets[key].reference!.audioId);
      expect(palette.resolve(id)!.instrument.soundFont!.sampleAssets).toEqual(expected);
    }
  });

  it("omits a preset with a hole inside its stated range rather than substituting a voice", async () => {
    const entry = bundledEntries.find(e => e.id === "sc-lightweight-synth-piano")!;
    const resource = await entry.load(false);
    const { instrument } = resource.payload as InstrumentDefinition;
    instrument.regions = instrument.regions.filter(r => r.keyHigh < 60 || r.keyLow > 60);
    const loader = vi.spyOn(entry, "load").mockResolvedValue(resource);
    try {
      const sparse = await scorePalette();
      expect(sparse.resolve(entry.id)).toBeUndefined();
      expect(sparse.instruments.some(item => item.id === entry.id)).toBe(false);
      expect(sparse.resolve("sc-glockenspiel")?.instrument.soundFont).toBeDefined();
    } finally {
      loader.mockRestore();
    }
  });

  it("persists only the selected samples, deduplicates tracks and propagates download failure and cancellation", async () => {
    const entry = bundledEntries.find(e => e.id === "sc-lightweight-synth-piano")!;
    const resource = await entry.load(false);
    const controller = new AbortController();
    const loader = vi.spyOn(entry, "load").mockResolvedValue(resource);
    const score = { tracks: [{ instrument: "keys" }, { instrument: entry.id }, { instrument: entry.id }] };
    try {
      await cacheScoreSamples(score, controller.signal);
      expect(loader).toHaveBeenCalledExactlyOnceWith(expect.any(Boolean), true, { signal: controller.signal });
      loader.mockRejectedValueOnce(new Error("remote.network"));
      await expect(cacheScoreSamples(score, controller.signal)).rejects.toThrow("remote.network");
      controller.abort();
      await expect(cacheScoreSamples(score, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
      expect(loader).toHaveBeenCalledTimes(2);
    } finally {
      loader.mockRestore();
    }
  });
});
