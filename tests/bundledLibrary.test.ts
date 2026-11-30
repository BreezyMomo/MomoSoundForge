import { describe, expect, it, vi } from "vitest";
import { bundledEntries } from "../src/bundledLibrary";
import { resourceProject } from "../src/soundResources";
import { sealResource } from "../src/resourceGraph";
import { parseDefinition } from "../src/soundDefinitions";
import { synthParameters } from "../src/synthesizers";
import type { InstrumentDefinition } from "../src/soundDefinitions";

describe("offline SuperCollider catalog", () => {
  it("covers the production list and reuses the existing engine presets", () => {
    const count = (role: string) =>
      bundledEntries.filter((e) => e.role === role).length;
    expect([count("effect"), count("instrument")]).toEqual([168, 72]);
    expect(bundledEntries.filter((e) => e.enginePreset)).toHaveLength(2);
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
      expect(regions.map((r) => r.keyLow)).toEqual([
        36, 37, 38, 39, 40, 41, 42, 43,
      ]);
      expect(new Set(regions.map((r) => r.synth?.id)).size).toBe(8);
      expect(network).not.toHaveBeenCalled();
    } finally {
      network.mockRestore();
    }
  });
});
