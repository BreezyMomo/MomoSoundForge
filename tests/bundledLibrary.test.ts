import { describe, expect, it, vi } from "vitest";
import { bundledCredits, bundledEntries } from "../src/bundledLibrary";
import { resourceProject } from "../src/soundResources";
import { sealResource } from "../src/resourceGraph";
import { parseDefinition } from "../src/soundDefinitions";
import { synthParameters } from "../src/synthesizers";
import type { InstrumentDefinition } from "../src/soundDefinitions";
import { getInstrumentPads, isDrumPerformance } from "../src/instrumentPads";

describe("offline SuperCollider catalog", () => {
  it("recognizes authored kit pieces even when a key also has a recorded articulation", async () => {
    const kits = bundledEntries.filter(entry => entry.family === 'Drum kits');
    expect(kits.length).toBeGreaterThan(0);
    for (const entry of kits) {
      const resource = await entry.load(false);
      const { instrument } = resource.payload as InstrumentDefinition;
      const pads = getInstrumentPads(instrument);
      expect(pads.map(pad => pad.midi)).toEqual([...new Set(instrument.regions.map(r => r.keyLow))].sort((a,b) => a-b));
      expect(new Set(pads.map(pad => pad.id)).size).toBe(pads.length);
      if (entry.id === 'sc-acoustic-style-drum-kit') {
        const recording = { ...instrument.regions[0], assetId: 'alternate-take', synth: undefined };
        const mixed = { ...instrument, id:'local-copy', source:'Recorded session', regions:[recording,...instrument.regions] };
        expect(getInstrumentPads(mixed)).toEqual(pads);
        expect(pads.find(pad => pad.midi === 43)?.id).toBe('ride');
        expect(isDrumPerformance({...mixed, performance:{kind:'pitch'}})).toBe(false);
      }
    }
  });
  it("covers the production list and reuses the existing engine presets", () => {
    const count = (role: string) =>
      bundledEntries.filter((e) => e.role === role).length;
    expect([count("effect"), count("instrument")]).toEqual([168, 68]);
    expect(bundledEntries.filter((e) => e.enginePreset).map((e) => e.enginePreset)).toEqual(["drum"]);
    expect(bundledEntries.filter(e=>e.role==="effect").every(e=>e.kind==="synth" && !e.enginePreset)).toBe(true);
    expect(new Set(bundledEntries.map((e) => e.id)).size).toBe(
      bundledEntries.length,
    );
  });

  it("opens classic effects and building blocks from the same effects catalog",async()=>{
    for (const [name,kind] of [["Coin Pickup","synth"], ["Low Impact Body","synth"]]) {
      const entry=bundledEntries.find(e=>e.names.en===name)!;
      expect(entry.role).toBe("effect");
      const resource=await entry.load(true);
      expect(resource.kind).toBe(kind);
      const layer=resourceProject(resource).inputs[0];
      expect(layer.name).toBe(name);
      expect(layer.player.synth?.algorithm).toBe("supercollider-v1");
    }
  });

  it("loads localized, independently editable resources without a network fetch", async () => {
    const network = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("offline"));
    try {
      const cue = bundledEntries.find(
        (e) => e.names.en === "Shallow Water Footstep",
      )!;
      const [zh, en] = await Promise.all([cue.load(false), cue.load(true)]);
      const definition = parseDefinition(zh.payload);
      expect(definition.schema).toBe("momo.synth/v1");
      if (definition.schema !== "momo.synth/v1")
        throw Error("wrong resource kind");
      expect(synthParameters(definition).map((p) => p.name)).toEqual([
        "水深",
        "飞溅量",
      ]);
      const noSamples = async () => {
        throw Error("unexpected sample");
      };
      expect((await sealResource(zh, noSamples)).root).toBe(
        (await sealResource(en, noSamples)).root,
      );
      expect(en.name).toBe("Shallow Water Footstep");
      const kit = await bundledEntries
        .find((e) => e.names.en === "Taiko Kit")!
        .load(false);
      const regions = (kit.payload as InstrumentDefinition).instrument.regions;
      expect([...new Set(regions.map((r) => r.keyLow))].sort((a,b) => a-b)).toEqual([
        36, 37, 38, 39, 40, 41, 42, 43,
      ]);
      expect(new Set(regions.filter(r => r.synth).map(r => r.synth!.id)).size).toBe(8);
      expect(regions.some(region => region.assetId)).toBe(true);
      expect(network).not.toHaveBeenCalled();
    } finally {
      network.mockRestore();
    }
  });
  it("checks recorded instrument downloads against the pinned library before use", async () => {
    const entry = bundledEntries.find(e => e.id === "sc-steel-tongue-drum")!;
    expect(entry.generation).toBe("mixed");
    const network = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(new Uint8Array([1])));
    try {
      await entry.load(false);
      expect(network).not.toHaveBeenCalled();
      await expect(entry.load(false, true)).rejects.toThrow("remote.verify");
      const url = new URL(String(network.mock.calls[0][0]));
      expect(new URL("../credits.html", url).href).toBe(bundledCredits);
      expect(url.pathname).toMatch(/\/audio\/audio-[a-f0-9]{64}\.pcm\.bin$/);
    } finally {
      network.mockRestore();
    }
  });
});
