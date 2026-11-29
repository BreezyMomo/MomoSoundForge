import { beforeAll, describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { createStarterVoice, padNote } from "../src/phraseEditing";
import { definitionProject, bindDefinition } from "../src/soundDefinitions";
import { prepareScEngine } from "../src/supercollider/runtime";
import {
  parseScProgram,
  scProgram,
  usesSuperCollider,
} from "../src/supercollider/program";
import { renderProject, encodeWav } from "../src/engine";
import { packProject, unpackProject } from "../src/resourcePackage";
import { selectRegion } from "../src/instruments";

const rate = 16000;
beforeAll(() =>
  prepareScEngine(
    async () =>
      Uint8Array.from(
        await readFile(
          "node_modules/supersonic-scsynth-core/wasm/clockwork-scsynth.wasm",
        ),
      ).buffer,
  ),
);
describe("offline scsynth instrument contract", () => {
  it("rings on a strike, releases a held flute, and isolates alternating renders", () => {
    const drum = createStarterVoice("drum"),
      flute = createStarterVoice("flute");
    const project = definitionProject(drum),
      layer = project.inputs[0];
    const score = layer.player.score!;
    const note = padNote(drum.instrument, 64, 0);
    score.notes = [{ ...note, duration: 0.25 }];
    const hit = renderProject(project, rate);
    const peak = (a: Float32Array) =>
      a.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
    expect(peak(hit.left)).toBeGreaterThan(0.01);
    expect(peak(hit.left.subarray(rate / 2, rate))).toBeGreaterThan(0.001);
    score.notes[0].duration = 2;
    expect(Buffer.from(encodeWav(renderProject(project, rate)))).toEqual(
      Buffer.from(encodeWav(hit)),
    );
    const wind = bindDefinition(project, layer.id, flute, drum.instrument.id);
    const sustained = renderProject(wind, rate);
    expect(peak(sustained.left.subarray(rate / 2, rate))).toBeGreaterThan(0.01);
    wind.inputs[0].player.score!.notes[0].duration = 0.25;
    const released = renderProject(wind, rate);
    expect(peak(released.left.subarray(rate / 2))).toBeLessThan(0.00001);
    expect(Buffer.from(encodeWav(renderProject(project, rate)))).toEqual(
      Buffer.from(encodeWav(hit)),
    );
  });

  it("carries the compiled definition, alternate articulations and extended melody pitches through a portable project", async () => {
    const original = createStarterVoice("flute");
    const project = definitionProject(original),
      layer = project.inputs[0];
    const note = {
      ...padNote(original.instrument, 78, 0),
      articulation: "sustain",
    };
    layer.player.score!.notes = [note];
    const drum = createStarterVoice("drum", [note]);
    const next = bindDefinition(
      project,
      layer.id,
      drum,
      original.instrument.id,
    );
    const reopened = await unpackProject(await packProject(next));
    const score = reopened.inputs[0].player.score!;
    expect(score.notes[0]).toMatchObject({
      midi: 78,
      articulation: "sustain",
      start: 0,
      duration: 1,
    });
    const region = selectRegion(
      score.instruments[0],
      score.notes[0],
      0,
      new Map(),
    );
    expect(region?.synth?.scProgram).toEqual(scProgram("steelTongue"));
    expect(usesSuperCollider(reopened)).toBe(true);
    expect(renderProject(reopened, rate).peak).toBeGreaterThan(0.01);
    expect(Object.keys(reopened.assets)).toHaveLength(0);
  });

  it("rejects unrecognized engines and modified binary programs before starting a render", () => {
    const sc = scProgram("bambooDizi");
    expect(() =>
      parseScProgram({ ...sc, engine: "other" }),
    ).toThrow("error.scVersion");
    expect(() =>
      parseScProgram({ ...sc, synthDef: sc.synthDef.slice(8) }),
    ).toThrow("definition.invalid");
  });
});
