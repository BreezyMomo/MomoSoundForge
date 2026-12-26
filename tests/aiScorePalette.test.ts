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

  it("shares compact performance bands and drum pad names, keeping definitions and samples on device", () => {
    const brief = JSON.parse(JSON.stringify(palette));
    expect(Object.keys(brief)).toEqual(["instruments"]);
    expect(JSON.stringify(brief)).not.toMatch(/"(assetId|source|synth|regions|channels|reference|audioId|sampleAssets)":/);
    expect(JSON.stringify(brief).length).toBeLessThan(48000);
    const ids = palette.instruments.map(item => item.id);
    expect(ids).toEqual(expect.arrayContaining([
      "keys", "pluck", "pad", "bass", "sc-glide-whistle", "sc-lightweight-synth-piano",
      "sc-steel-string-guitar", "sc-glockenspiel",
    ]));
    expect(ids).toEqual(expect.arrayContaining(["sc-violin", "sc-guzheng", "sc-electronic-drum-kit", "sc-orchestral-percussion-kit"]));
    expect(palette.instruments.find(e => e.id === "sc-electronic-drum-kit")?.pads?.[0]).toMatchObject({ midi: 36 });
    expect(palette.instruments.find(e => e.id === "sc-orchestral-percussion-kit")?.articulations[0].roundRobin).toBe(true);
    expect(palette.resolve("unknown")).toBeUndefined();
  });

  it("maps both velocity extremes of every advertised pitch and technique without reading PCM", () => {
    for (const { id, articulations, kind } of palette.instruments) {
      const { instrument, assets } = palette.resolve(id)!;
      expect(kind === "soundfont").toBe(!!instrument.soundFont);
      const score = { ...emptyScore(), instruments: [instrument] };
      for (const { id: articulation, bands } of articulations) {
        for (const [lo, hi, soft, loud] of bands) {
          const notes = [];
          for (let midi = lo; midi <= hi; midi++) {
            for (const velocity of [soft, loud]) {
              notes.push({ id: String(notes.length), instrumentId: instrument.id,
                articulation, midi, velocity, start: 0, duration: 0.01 });
            }
          }
          validateScore({ ...score, notes }, assets);
          expect(scoreIssues({ ...score, notes }, assets, 64).filter(i => i.key !== "score.noSustain"), id).toEqual([]);
        }
      }
      if (!instrument.soundFont) continue;
      const needed = requiredScoreAssets({ ...score, notes: [{
        id: "one", instrumentId: instrument.id, articulation: articulations[0].id,
        midi: articulations[0].bands[0][0], velocity: 1, start: 0, duration: 0.01,
      }] }, assets, 0);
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
