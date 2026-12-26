import { describe, expect, it } from "vitest";
import { applyEdits, AUTHORING_SCHEMA } from "../src/aiAuthoring";
import { encodeWav, renderProject } from "../src/engine";
import { emptyScore, noteEndSeconds, type NoteEvent } from "../src/instruments";
import { encodeSamples, makeComposition, makeLayer, makeProject, type Project } from "../src/model";
import { readPhrase, selectionRange, type PhraseEdit } from "../src/phraseRevision";
import { acceptPhraseTake, localPhraseTake, phraseBrief, type Revision } from "../src/phraseTakes";
import { packProject, unpackProject } from "../src/resourcePackage";
import { noteTrackDefinition } from "../src/soundDefinitions";
import { MusicExchange } from "../src/studio/musicExchange";
import { BASIC_SYNTH } from "../src/synthesizers";

function example(): Revision {
  const { instrument } = noteTrackDefinition(BASIC_SYNTH);
  instrument.id = "internal-voice";
  instrument.regions[0].keyLow = 50;
  const note = (id: string, start: number, midi = 60, duration = .4): NoteEvent => ({
    id, start, midi, duration, instrumentId: instrument.id, velocity: 96, articulation: "normal",
    performanceData: { private: "performance annotation" }, expression: { swell: .2 },
  });
  const lead = makeLayer({ type: "instrument", duration: 6, name: "Private track", id: "lead",
    score: { ...emptyScore(), instruments: [instrument], notes: [
      note("before", 2), note("hold", 3.75, 64), note("root", 4),
      note("chord", 4, 67), note("passing", 5), note("carry", 7, 62, 2), note("edge", 8),
    ] } });
  const base: Project = { ...makeProject("Private title"), duration: 6, bpm: 120,
    inputs: [lead, makeLayer({ id: "keep", start: 2, duration: .3 })] };
  return { base, range: { path: [], id: "lead", fromBeat: 4, toBeat: 8 }, playback: { start: 2, end: 4 }, bars: "2" };
}

describe("selection-bound edits", () => {
  it("allows a loop source rewrite only when the full clip is selected, retaining its timing and tracks", () => {
    const { base } = example();
    const address = { path: [], id: "lead" };
    base.duration = 18;
    Object.assign(base.inputs[0], { duration: 18, loop: true });
    expect(selectionRange(base, address, 0, { start: 6, end: 12 })).toBeUndefined();
    const range = selectionRange(base, address, 0, { start: 0, end: 18 })!;
    expect(range).toEqual({ ...address, fromBeat: 0, toBeat: 12, allPasses: true });
    const take = localPhraseTake({ base, range, playback: { start: 0, end: 18 }, bars: "1–9" }, "soft", "Soft");
    expect(take.project.inputs).toHaveLength(2);
    expect(take.project.inputs[0]).toMatchObject({ id: "lead", duration: 18, loop: true, sourceEnd: 6 });
    expect(take.project.inputs[1]).toBe(base.inputs[1]);
    expect(readPhrase(take.project, range).notes.every(n => n.velocity < 96)).toBe(true);
    expect(() => applyEdits(base, [{ op: "phrase", ...range, allPasses: undefined, notes: [] }])).toThrow("phraseBlock.loop");
  });

  it("preserves the sound of subsequent unselected round-robin notes", () => {
    const { base, range } = example();
    const { regions } = base.inputs[0].player.score!.instruments[0];
    regions.push({ ...regions[0], id: "different", roundRobin: 1, tuneCents: 5 });
    expect(() => applyEdits(base, [{ op: "phrase", ...range, notes: [] }])).toThrow("phraseRev.rotation");
    expect(() => applyEdits(base, [{ op: "phrase", ...range, notes: [{ id: "root" }] }])).not.toThrow();
  });

  it("accepts multiple tracks as one batch and rejects a bad second edit atomically", () => {
    const { base, range } = example();
    base.inputs[1] = { ...structuredClone(base.inputs[0]), id: "bass" };
    const first: PhraseEdit = { op: "phrase", ...range, notes: [{ id: "root" }] };
    const second: PhraseEdit = { ...first, id: "bass", notes: [] };
    expect(() => applyEdits(base, [first, { ...second, toBeat: 18 }])).toThrow();
    expect(readPhrase(base, range).notes).toHaveLength(3);
    const next = applyEdits(base, [first, second]);
    expect(readPhrase(next, range).notes).toHaveLength(1);
    expect(readPhrase(next, { ...range, id: "bass" }).notes).toHaveLength(0);
  });

  it("maps a stretched, trimmed clip in a late group onto the source beat ruler", () => {
    const { base, range } = example();
    const layer = base.inputs[0];
    Object.assign(layer, { sourceStart: 1, sourceEnd: 5, start: 1, speed: 2, duration: 2 });
    const nested = { ...makeProject("nested"), duration: 10, inputs: [makeComposition(base, { id: "group", start: 3 })] };
    const address = { id: "lead", path: ["group"] };
    const selection = selectionRange(nested, address, 3, { start: 4.5, end: 5.5 })!;
    expect(selection).toEqual({ ...range, path: ["group"] });
    expect(readPhrase(nested, selection).notes.map(n => n.id)).toEqual(["root", "chord", "passing"]);
    const edited = applyEdits(nested, [{ op: "phrase", ...selection, notes: [] }]);
    expect(readPhrase(edited, selection).notes).toHaveLength(0);
    expect(readPhrase(edited, selection).kept).toEqual(readPhrase(nested, selection).kept);
    nested.inputs[0].loop = true;
    expect(() => readPhrase(nested, selection)).toThrow("phraseBlock.group");
  });

  it("replaces only whole notes, preserving expression data, boundary holds and other tracks", () => {
    const { base, range } = example();
    const original = structuredClone(base);
    const changed = applyEdits(base, [{ op: "phrase", ...range, notes: [{ id: "root", velocity: 77 }, { id: "chord" }] }]);
    expect(AUTHORING_SCHEMA.operations.phrase).toHaveProperty("fromBeat");
    expect(readPhrase(changed, range).notes).toEqual([
      { ...readPhrase(base, range).notes[0], velocity: 77 }, readPhrase(base, range).notes[1],
    ]);
    expect(readPhrase(changed, range).kept).toEqual(readPhrase(base, range).kept);
    expect(changed.inputs[1]).toMatchObject(base.inputs[1]);
    expect(base).toEqual(original);
  });

  it("rejects invalid or escaping notes and rolls back the entire batch", () => {
    const { base, range } = example();
    const edit: PhraseEdit = { op: "phrase", ...range, notes: [] };
    for (const notes of [
      [{ id: "root", start: 3.8 }], [{ id: "root", duration: 4.1 }], [{ id: "edge", start: 7 }],
      [{ id: "root", midi: 38 }], [{ id: "new" }], [{ id: "root", velocity: 128 }],
      [{ id: "root" }, { id: "root" }], [{ id: "root", unrelated: 0 }], Array(257).fill({ id: "root" }),
    ]) {
      expect(() => applyEdits(base, [{ op: "project", patch: { name: "Rejected" } }, { ...edit, notes }])).toThrow();
      expect(base.name).toBe("Private title");
    }
    for (const patch of [{ fromBeat: NaN }, { fromBeat: 9 }, { toBeat: Infinity }, { toBeat: 13 }])
      expect(() => applyEdits(base, [{ ...edit, ...patch }])).toThrow("phraseBlock.range");
    for (const flag of ["loop", "reverse"] as const) {
      base.inputs[0][flag] = true;
      expect(() => applyEdits(base, [edit])).toThrow();
      base.inputs[0][flag] = false;
    }
  });
});

describe("local and AI phrase takes", () => {
  it("auditions a sparser passage without breaking chords, saves and reopens with identical native WAV", async () => {
    const revision = example(), { base, range } = revision;
    const take = localPhraseTake(revision, "sparse", "Less");
    expect(readPhrase(take.project, range).notes.map(n => n.id)).toEqual(["root", "chord"]);
    expect(take.project.inputs[1]).toBe(base.inputs[1]);
    const wav = (p: Project) => Buffer.from(encodeWav(renderProject(p, 8000)));
    expect(wav(take.project).equals(wav(base))).toBe(false);
    expect(wav(await unpackProject(await packProject(take.project))).equals(wav(take.project))).toBe(true);
    const light = localPhraseTake(revision, "soft", "Softer");
    expect(readPhrase(light.project, range).notes[0].velocity).toBeLessThan(96);
    expect(readPhrase(base, range).notes[0].velocity).toBe(96);
  });

  it("restricts the model brief, maps aliases, and supports expression-only edits", () => {
    const revision = example(), { base, range } = revision;
    const brief = phraseBrief(readPhrase(base, range), "Try softer", "en");
    expect(JSON.stringify(brief)).not.toMatch(/Private|internal-voice|performance annotation|before|passing|assets|\.wav/);
    expect(brief.scoreFormat.original).toHaveLength(3);
    const take = acceptPhraseTake(revision, { candidates: [{ name: "Slur", notes: [
      { id: "n1", expression: { touch: "legato" } }, { id: "n2" }, { id: "n3" },
    ] }] });
    const note = readPhrase(take.project, range).notes[0];
    expect(note).toMatchObject({ id: "root", expression: { touch: "legato", swell: .2 }, performanceData: { private: "performance annotation" } });
    const inserted = acceptPhraseTake(revision, { candidates: [{ name: "Another", notes: [
      { instrumentId: "i1", start: 6, duration: .5, midi: 60, velocity: 74, articulation: "normal" },
    ] }] });
    expect(readPhrase(inserted.project, range).notes[0].instrumentId).toBe("internal-voice");
    for (const invalid of [
      { name: "A", notes: [{ id: "outside" }] }, { name: "B", notes: [{ id: "n1", start: 8 }] },
      { name: "C", notes: [], gain: 1 }, { name: "D", notes: [{ id: "n1", expression: { swell: 12 } }] },
      { name: "E", notes: [{ id: "n1" }, { id: "n2" }, { id: "n3" }] },
    ]) expect(() => acceptPhraseTake(revision, { candidates: [invalid] })).toThrow();
  });

  it("merges per-field edits, resets explicitly and compares the actual resulting notes", () => {
    const revision = example(), { base, range } = revision;
    const original = readPhrase(base, range).notes[0];
    original.expression = { bend: -200, slide: -80, vibrato: 19, curve: [[0, .5], [1, 1]] };
    const voice = base.inputs[0].player.score!.instruments[0].regions[0].synth;
    const take = (expression: unknown) => acceptPhraseTake(revision, { candidates: [{ name: "Edit", notes: [
      { id: "n1", expression }, { id: "n2" }, { id: "n3" },
    ] }] });
    const edited = (expression: unknown) => readPhrase(take(expression).project, range).notes[0];
    expect(edited({ touch: "legato" }).expression).toEqual({ ...original.expression, touch: "legato" });
    expect(edited({ bend: null, curve: [[0, 1], [1, .7]] }).expression)
      .toEqual({ slide: -80, vibrato: 19, curve: [[0, 1], [1, .7]] });
    expect(edited(null).expression).toBeUndefined();
    for (const same of [{}, { bend: -200 }, { touch: null }])
      expect(() => take(same)).toThrow("phraseRev.unchanged");
    for (const invalid of [[], false, { unknown: null }, { slide: -1500 }, { curve: [] }])
      expect(() => take(invalid)).toThrow();
    expect(base.inputs[0].player.score!.instruments[0].regions[0].synth).toBe(voice);
    const changed = applyEdits(base, [{ op: "phrase", ...range, notes: [
      { id: "root", expression: { slide: 90 }, performanceData: { pressure: .7 } },
    ] }]);
    const note = readPhrase(changed, range).notes[0];
    expect(note.expression).toEqual({ ...original.expression, slide: 90 });
    expect(note.performanceData).toEqual({ private: "performance annotation", pressure: .7 });
    expect(original.expression.slide).toBe(-80);
    expect(original.performanceData).toEqual({ private: "performance annotation" });
    expect(() => take({ bend: 170 })).not.toThrow();
  });

  it("warns about new short recordings and clipped releases, accounting for the visible trim", () => {
    const revision = example(), { base, range } = revision;
    const layer = base.inputs[0], score = layer.player.score!;
    const region = score.instruments[0].regions[0];
    delete region.synth;
    delete region.synthValues;
    Object.assign(region, { rootMidi: 60, releaseSeconds: .1, assetId: "a" });
    base.assets.a = { id: "a", name: "Tone", sampleRate: 8000, channels: [encodeSamples(new Float32Array(8000))] };
    layer.sourceEnd = 4;
    score.notes = [{ ...readPhrase(base, range).notes[0], start: 6, duration: 1.7 }];
    const take = (bend: number) => acceptPhraseTake(revision, { candidates: [{ name: "Edit", notes: [
      { id: "n1", expression: { bend } },
    ] }] });
    const rising = take(1200);
    expect(rising).toMatchObject({ shortSamples: 1, clippedTails: 0 });
    expect(noteEndSeconds(readPhrase(rising.project, range).notes[0], region, base.assets, score.bpm)).toBeLessThan(3.85);
    const falling = take(-1200);
    expect(falling).toMatchObject({ shortSamples: 0, clippedTails: 1 });
    expect(noteEndSeconds(readPhrase(falling.project, range).notes[0], region, base.assets, score.bpm)).toBeCloseTo(4.05);
    score.notes[0].expression = { bend: 1200 };
    expect(localPhraseTake(revision, "soft", "Lighter")).toMatchObject({ shortSamples: 0, clippedTails: 0 });
  });

  it("labels hit regions, keeping any stored metadata but rejecting new inaudible expression", () => {
    const revision = example(), { base, range } = revision;
    const region = base.inputs[0].player.score!.instruments[0].regions[0];
    region.fixedPitch = true;
    expect(phraseBrief(readPhrase(base, range), "Try softer", "en").instruments[0].regions[0][5]).toBe("hit");
    const take = localPhraseTake(revision, "soft", "Softer");
    expect(readPhrase(take.project, range).notes[0].expression).toEqual({ swell: .2 });
    expect(() => acceptPhraseTake(revision, { candidates: [{ name: "Bend", notes: [
      { id: "n1", expression: { bend: 150 } }, { id: "n2" }, { id: "n3" },
    ] }] })).toThrow("phraseRev.hit");
    for (const expression of [{ swell: 0 }, { swell: null }, null, { rate: 4 }]) {
      expect(() => acceptPhraseTake(revision, { candidates: [{ name: "Erase", notes: [
        { id: "n1", expression }, { id: "n2" }, { id: "n3" },
      ] }] })).toThrow("phraseRev.hit");
    }
    const preserved = acceptPhraseTake(revision, { candidates: [{ name: "Softer", notes: [
      { id: "n1", expression: {}, velocity: 55 }, { id: "n2" }, { id: "n3" },
    ] }] });
    expect(readPhrase(preserved.project, range).notes[0].expression).toEqual({ swell: .2 });
  });

  it("stages a single take through an explicit editor offer and rejects stale or cancelled submissions", async () => {
    const revision = example(), { base, range } = revision;
    const bridge = new MusicExchange();
    const brief = phraseBrief(readPhrase(base, range), "Less", "en");
    const reply = { requestId: brief.requestId, candidates: [{ name: "Less", notes: [{ id: "n1" }] }] };
    const accept = async (data: unknown) => { acceptPhraseTake(revision, data); };
    const cancel = bridge.offer(brief, accept);
    cancel();
    await expect(bridge.handle("music_submit", reply, () => true)).rejects.toThrow("aiMusic.closed");
    bridge.offer(brief, accept);
    await expect(bridge.handle("music_submit", { ...reply, requestId: "expired" }, () => true)).rejects.toThrow("ai.stale");
    await expect(bridge.handle("music_submit", reply, () => true)).resolves.toEqual({ accepted: 1, projectChanged: false });
    expect(readPhrase(base, range).notes).toHaveLength(3);
  });
});
