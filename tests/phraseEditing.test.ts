import { readFile } from "node:fs/promises";
import { prepareScEngine } from "../src/supercollider/runtime";
import { beforeAll, describe, expect, it } from "vitest";
import {
  createStarterVoice,
  chordAtNote,
  spreadChord,
  padNote,
  playableKeys,
  melodyPitchRows,
  moveNoteToLane,
  writePhrase,
} from "../src/phraseEditing";
import { bindDefinition, definitionProject } from "../src/soundDefinitions";
import { renderScore, scoreRegions } from "../src/instruments";
import { generationMethod, resourceFromProject } from "../src/soundResources";
import { importResource } from "../src/soundResources";
import {
  setPlayableKeys,
  sharedInstrumentVoice,
} from "../src/instrumentEditing";
import {
  makeLayer,
  encodeSamples,
  parseProject,
  reusableInput,
} from "../src/model";

describe("two-bar instrument phrases", () => {
  beforeAll(()=>prepareScEngine(async()=>Uint8Array.from(await readFile("node_modules/supersonic-scsynth-core/wasm/clockwork-scsynth.wasm")).buffer));
  it("has eight playable drum pads and retains the notes when a sustained voice replaces them", () => {
    const drum = createStarterVoice("drum"),
      flute = createStarterVoice("flute");
    expect(playableKeys(drum.instrument)).toEqual([
      60, 62, 64, 65, 67, 69, 71, 72,
    ]);
    const p = definitionProject(drum),
      track = p.inputs[0];
    const notes = [
      padNote(drum.instrument, 60, 0),
      padNote(drum.instrument, 67, 7.5),
    ];
    const result = bindDefinition(
      writePhrase(p, track.id, notes, 8),
      track.id,
      flute,
    );
    expect(result.inputs[0].player.score!.notes).toEqual(
      notes.map((n) => ({ ...n, instrumentId: flute.instrument.id })),
    );
    const sound = (duration: number) =>
      renderScore(
        {
          ...result.inputs[0].player.score!,
          notes: [{ ...notes[0], instrumentId: flute.instrument.id, duration }],
        },
        {},
        2,
        8000,
        42,
      ).left;
    expect(sound(1)).not.toEqual(sound(0.25));
  });
  it("keeps synthesized regions portable when reusing a single-instrument clip", () => {
    const project = definitionProject(createStarterVoice("drum"));
    const { input, assets } = reusableInput(project);
    expect(input.player.score!.instruments[0].regions[0].assetId).toBe("");
    expect(() =>
      parseProject({ ...project, inputs: [input], assets }),
    ).not.toThrow();
  });
  it("opens an existing melody on the pitches it actually uses", () => {
    const flute = createStarterVoice("flute").instrument;
    const pitches = playableKeys(flute);
    const notes = [71, 74, 76, 78].map((midi, i) => padNote(flute, midi, i));
    const wide = [60, 67, 84].map((midi, i) => padNote(flute, midi, i));
    expect(melodyPitchRows(pitches, wide, flute.id)).toEqual(Array.from({length: 25}, (_, i) => 60 + i));
    expect(melodyPitchRows(pitches, notes, flute.id)).toEqual([70, 71, 72, 73, 74, 75, 76, 77, 78, 79]);
    expect(melodyPitchRows(pitches, [], flute.id)).toHaveLength(8);
    expect(melodyPitchRows([30, 100], [])).toContain(30);
    expect(melodyPitchRows([60, 64], [])).toEqual([60, 61, 62, 63, 64]);
  });
  it("moves a hit between kit pieces with different styles and velocity ranges", () => {
    const kit = createStarterVoice("drum").instrument;
    const base = kit.regions[0];
    kit.regions = [
      {...base, id:"kick", keyLow:36, keyHigh:36, articulation:"kick"},
      {...base, id:"soft", keyLow:38, keyHigh:38, articulation:"brush", velocityLow:1, velocityHigh:35},
      {...base, id:"loud", keyLow:38, keyHigh:38, articulation:"rim", velocityLow:100, velocityHigh:127},
    ];
    const hit = {...padNote(kit,36,3.5), velocity:90, duration:0.25};
    expect(moveNoteToLane(kit,hit,38)).toEqual({...hit, midi:38, velocity:100, articulation:"rim"});
    expect(moveNoteToLane(kit,hit,37)).toBe(hit);
  });
  it.each([
    ["strum", 20], ["sequential-strike", 60], ["arpeggiate", 100], ["sequential-pluck", 45],
  ] as const)("places %s attacks %i ms apart on the current timeline and preserves the other note data", (action, intervalMs) => {
    const definition = createStarterVoice("flute");
    const chord = [67, 60, 64, 64].map(midi => padNote(definition.instrument, midi, 2));
    const otherPart = {...chord[1], id:"other", instrumentId:"other-guitar"};
    const nextBeat = {...chord[0], id:"later", start:2.25};
    const unavailable = {...chord[0], midi:61, id:"missing-style", articulation:"unmapped"};
    const notes = [...chord, otherPart, nextBeat, unavailable];
    const regions = scoreRegions({...definitionProject(definition).inputs[0].player.score!, notes}, 1);
    expect(chordAtNote(notes, chord[1], regions)).toEqual(chord);
    expect(chordAtNote(notes, nextBeat, regions)).toEqual([]);
    expect(chordAtNote(notes, unavailable, regions)).toEqual([]);
    expect(chordAtNote([chord[2],chord[3]], chord[2], regions)).toEqual([]);
    for (const dir of ["ascending", "descending"] as const) {
      const project = definitionProject(definition);
      const track = project.inputs[0];
      track.player.score!.bpm = 90;
      track.speed = 1.5;
      const secondsPerBeat = 60 / track.player.score!.bpm / track.speed;
      const played = spreadChord(chord, secondsPerBeat, action, dir);
      const edited = writePhrase(project, track.id, played, 4);
      const saved = parseProject(JSON.parse(JSON.stringify(edited))).inputs[0].player.score!;
      const steps = dir === "ascending" ? [2, 0, 1, 1] : [0, 2, 1, 1];
      saved.notes.forEach((note, i) => {
        expect((note.start - 2) * 60 / saved.bpm / track.speed).toBeCloseTo(steps[i] * intervalMs / 1000, 8);
        expect({...note, start:2}).toEqual(chord[i]);
      });
      expect(chord.map(note => note.start)).toEqual([2,2,2,2]);
    }
  });
  it("edits playable pitches together and protects an authored velocity mapping", () => {
    const voice = createStarterVoice("flute");
    const picked = setPlayableKeys(voice, [60, 62, 63, 67]);
    expect(playableKeys(picked.instrument)).toEqual([60, 62, 63, 67]);
    expect(picked.instrument.regions.map((r) => [r.keyLow, r.keyHigh])).toEqual(
      [
        [60, 60],
        [62, 63],
        [67, 67],
      ],
    );
    expect(
      setPlayableKeys(picked, [60, 61, 62, 63]).instrument.regions,
    ).toHaveLength(1);
    const base = voice.instrument.regions[0];
    voice.instrument.regions = [
      { ...base, velocityHigh: 70 },
      { ...base, id: "strong", velocityLow: 71 },
    ];
    expect(sharedInstrumentVoice(voice)).toBeUndefined();
    expect(() => setPlayableKeys(voice, [60])).toThrow();
  });

  it("replaces just the selected instrument in a multi-instrument score", () => {
    const drum = createStarterVoice("drum"),
      flute = createStarterVoice("flute");
    const p = definitionProject(drum),
      track = p.inputs[0],
      score = track.player.score!;
    score.instruments.push(flute.instrument);
    const keep = padNote(drum.instrument, 67, 0),
      replace = padNote(flute.instrument, 62, 1);
    score.notes = [keep, replace];
    // Selecting the first voice's definition for the second voice must preserve independent identities.
    const next = bindDefinition(p, track.id, drum, flute.instrument.id)
      .inputs[0].player.score!;
    expect(next.instruments.map((i) => i.name)).toEqual([
      drum.instrument.name,
      drum.instrument.name,
    ]);
    expect(next.instruments[1].id).not.toBe(drum.instrument.id);
    expect(next.notes).toEqual([
      keep,
      { ...replace, instrumentId: next.instruments[1].id },
    ]);
  });
  it("extends an untrimmed player for a copied phrase and preserves a deliberate trim", () => {
    const p = definitionProject(createStarterVoice("drum")),
      track = p.inputs[0];
    const note = padNote(track.player.score!.instruments[0], 69, 13.5);
    expect(writePhrase(p, track.id, [note], 16).inputs[0]).toMatchObject({
      duration: 8,
      sourceEnd: 8,
      player: { duration: 8 },
    });
    track.duration = 2;
    track.sourceEnd = 2;
    expect(writePhrase(p, track.id, [note], 16).inputs[0]).toMatchObject({
      duration: 2,
      sourceEnd: 2,
      player: { duration: 8 },
    });
    expect(generationMethod(resourceFromProject(p))).toBe("synth");
    expect(generationMethod(importResource(createStarterVoice("drum")))).toBe(
      "synth",
    );
    // Classification follows the nested players including referenced samples.
    p.assets.sample = {
      id: "sample",
      name: "Sample",
      sampleRate: 8000,
      channels: [encodeSamples(new Float32Array(800))],
    };
    p.inputs.push(makeLayer({ type: "sample", assetId: "sample" }));
    expect(generationMethod(resourceFromProject(p))).toBe("mixed");
  });
});
