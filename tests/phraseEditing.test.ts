import { readFile } from "node:fs/promises";
import { prepareScEngine } from "../src/supercollider/runtime";
import { beforeAll, describe, expect, it } from "vitest";
import {
  createStarterVoice,
  chordAtNote,
  spreadChord,
  padNote,
  planPhraseCopy,
  playableKeys,
  melodyPitchRows,
  moveNoteToLane,
  writePhrase,
} from "../src/phraseEditing";
import { bindDefinition, definitionProject } from "../src/soundDefinitions";
import { MAX_SCORE_NOTES, renderScore, scoreRegions } from "../src/instruments";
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

describe("copy to next phrase", () => {
  const flute = createStarterVoice("flute").instrument;
  const drum = createStarterVoice("drum").instrument;
  const project = definitionProject(createStarterVoice("flute"));
  const note = (start: number) => padNote(flute, 60, start);
  const track = (notes: ReturnType<typeof note>[]) => makeLayer({
    type: "instrument", duration: 4,
    score: { schema: "momo.score/v1", bpm: 120, notes, instruments: [flute, drum] },
  });
  const plan = (layer: ReturnType<typeof track>, start = 0, length = 20, voice = flute) =>
    planPhraseCopy(layer, voice.id, start, scoreRegions(layer.player.score!, 1), length);

  it("adds only the current part, preserving expressive data, rests and other notes in one write", () => {
    const notes = [
      note(0), { ...note(4.125), velocity: 32, performanceData: { bend: [1, 2] } },
      { ...note(11), midi: 65 }, padNote(drum, 67, 13), note(20),
    ];
    const layer = { ...track(notes), sourceStart: 2, speed: 2, duration: 1 };
    const copy = plan(layer, 4);
    if (copy.issue) throw Error(copy.issue);
    const added = copy.duplicate();
    expect(added).toEqual(notes.slice(1, 3).map(n => ({ ...n, id: expect.any(String), start: n.start + 8 })));
    expect(new Set([...notes, ...added].map(n => n.id)).size).toBe(7);
    expect(added[0].performanceData).not.toBe(notes[1].performanceData);
    const before = { ...project, inputs: [layer], duration: 1 };
    const after = writePhrase(before, layer.id, [...notes, ...added], copy.end);
    expect(after.inputs[0]).toMatchObject({ sourceStart: 2, sourceEnd: 10, speed: 2, duration: 4 });
    expect(after.duration).toBe(4);
    expect(before.inputs[0].player.score!.notes).toEqual(notes);
    expect(plan(after.inputs[0], 4).issue).toBe("grid.copyOccupied");
  });

  it("never overwrites an occupied destination or cuts off a sustained note crossing its start", () => {
    for (const time of [7.5, 8, 15.99]) {
      expect(plan(track([note(0), note(time)])).issue).toBe("grid.copyOccupied");
    }
    expect(plan(track([note(7), note(16)])).issue).toBeNull();
    expect(plan(track([padNote(drum, 67, 7.5)]), 0, 20, drum).issue).toBeNull();
    expect(plan(track([padNote(drum, 67, 0)])).issue).toBe("grid.copyEmpty");
    expect(plan(track(Array.from({ length: MAX_SCORE_NOTES }, () => note(0)))).issue).toBe("grid.copyLimit");
  });

  it("keeps variation opt-in, reproducible and within 5%, moving simultaneous notes together", () => {
    const notes = [
      { ...note(0), velocity: 80 }, { ...note(0), midi: 67, velocity: 61 },
      { ...note(3.25), velocity: 127 }, { ...note(5), velocity: 20 },
    ];
    const before = structuredClone(notes);
    const layer = track(notes);
    const copy = plan(layer);
    if (copy.issue) throw Error(copy.issue);
    expect(copy.canVary).toBe(true);
    const direct = copy.duplicate(), varied = copy.duplicate(true);
    const changes = varied.map((n, i) => n.velocity - notes[i].velocity);
    expect(changes[0]).toBe(changes[1]);
    for (const [i, delta] of changes.entries()) {
      expect(delta).not.toBe(0);
      expect(Math.abs(delta)).toBeLessThanOrEqual(notes[i].velocity * 0.05);
      expect(direct[i]).toEqual({ ...notes[i], start: notes[i].start + 8, id: expect.any(String) });
      expect(varied[i]).toEqual({ ...direct[i], id: expect.any(String), velocity: notes[i].velocity + delta });
    }
    const replay = plan(track([...notes].reverse()));
    if (replay.issue) throw Error(replay.issue);
    expect(replay.duplicate(true).reverse().map(n => n.velocity)).toEqual(varied.map(n => n.velocity));
    expect(notes).toEqual(before);
    expect(layer.player.score!.notes).toEqual(before);
  });

  it("keeps narrow velocity overrides intact and disables variation for fixed or incompatible ranges", () => {
    const layer = track([{ ...note(0), velocity: 80 }]);
    const base = flute.regions[0];
    const voice = { ...flute, regions: [
      { ...base, id: "wide", velocityLow: 78, velocityHigh: 82 },
      { ...base, id: "override", velocityLow: 81, velocityHigh: 82 },
    ] };
    const score = layer.player.score!;
    score.instruments = [voice];
    const copy = plan(layer);
    if (copy.issue) throw Error(copy.issue);
    expect([78, 79]).toContain(copy.duplicate(true)[0].velocity);
    for (const velocities of [[78, 80], [80]]) {
      if (velocities.length === 1) voice.regions = [{ ...base, velocityLow: 80, velocityHigh: 80 }];
      score.notes = velocities.map(velocity => ({ ...note(0), velocity }));
      const fixed = plan(layer);
      if (fixed.issue) throw Error(fixed.issue);
      expect(fixed.canVary).toBe(false);
      expect(fixed.duplicate(true).map(n => n.velocity)).toEqual(velocities);
    }
  });

  it("protects trims, repeated and reversed clips, allowing copies fully inside the trim", () => {
    const layer = track([note(1)]);
    expect(plan({ ...layer, loop: true }).issue).toBe("grid.copyPlayback");
    expect(plan({ ...layer, reverse: true }).issue).toBe("grid.copyPlayback");
    expect(plan({ ...layer, sourceStart: 1, duration: 3 }).issue).toBe("grid.copyTrimmed");
    expect(plan({ ...layer, duration: 3 }).issue).toBe("grid.copyTrimmed");
    expect(plan(layer, 0, 3).issue).toBe("grid.copyTrimmed");
    const trimmed = { ...layer, player: { ...layer.player, duration: 12 } };
    expect(plan(trimmed).issue).toBe("grid.copyTrimmed");
    expect(plan({ ...trimmed, sourceEnd: 8, duration: 8 }).issue).toBeNull();
  });
});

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
