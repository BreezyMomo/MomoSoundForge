import { readFile } from "node:fs/promises";
import { beforeAll, describe, expect, it } from "vitest";
import { projectScoreIssues } from "../src/aiAuthoring";
import { renderProject } from "../src/engine";
import { DEFAULT_EXPORT, exportWav, prepareExport } from "../src/exportAudio";
import { parseProject } from "../src/model";
import { packProject, unpackProject } from "../src/resourcePackage";
import { compileScores, scorePalette, scoreFormat, type ScoreRequest } from "../src/studio/aiScore";
import { scoreRegions } from "../src/instruments";
import { prepareScEngine } from "../src/supercollider/runtime";

function response() {
  const leads = [
    [[0, 64, 0.85, 88], [1, 67, 0.4, 72], [1.5, 72, 1.2, 92], [3, 71, 0.7, 70],
      [4, 69, 1, 84], [5, 67, 1.45, 72], [6.5, 62, 0.4, 66], [7, 64, 1, 79]],
    [[0, 72, 1.35, 82], [1.5, 67, 0.35, 70], [2, 64, 1.75, 81],
      [4, 62, 0.85, 72], [5, 67, 0.4, 68], [5.5, 71, 1.25, 80], [7, 69, 0.8, 76]],
    [[0, 67, 0.45, 82], [0.5, 69, 0.45, 74], [1, 67, 0.45, 71], [2, 72, 1.8, 88],
      [4, 71, 1.45, 89], [5.5, 67, 0.4, 70], [6, 69, 0.75, 84], [7, 62, 1, 78]],
  ];
  return { candidates: leads.map((notes, i) => ({
    name: "Take " + i, bpm: 120, tracks: [
      { name: "Tune", instrument: ["keys", "sc-glide-whistle", "sc-saw-lead"][i], repeatBeats: 8, notes },
      { name: "Arpeggio", instrument: "pluck", repeatBeats: 8,
        notes: [52, 55, 60, 55, 50, 55, 59, 55].map((midi, beat) => [beat, midi, 0.88, beat % 2 ? 56 : 68]) },
      { name: "Bass", instrument: "bass", repeatBeats: 8, notes: [[0, 48, 3.8, 80], [4, 43, 4, 77]] },
    ],
  })) };
}

let palette: Awaited<ReturnType<typeof scorePalette>>;
const request = { seconds: 8, loop: true, count: 3 };
beforeAll(async () => {
  await prepareScEngine(async () => Uint8Array.from(
    await readFile("node_modules/supersonic-scsynth-core/wasm/clockwork-scsynth.wasm"),
  ).buffer);
  palette = await scorePalette();
});

describe("AI score exchange", () => {
  it("selects the requested take, velocity layer and alternating pads without downloading the library", async () => {
    const raw = { candidates: [{ name: "Study", bpm: 120, tracks: [
      { name: "Strings", instrument: "sc-violin", notes: [
        [0, 69, 0.5, 25], [1, 69, 0.5, 115], [2, 69, 0.5, 95, {articulation: "original-soft"}],
      ] },
      { name: "Drums", instrument: "sc-chiptune-drum-kit", notes: [[0,40,0.25,80], [1,40,0.25,80]] },
      { name: "Zither", instrument: "sc-guzheng", notes: [[0, 61, 0.5, 75, {articulation:"slide-up"}]] },
    ] }] };
    const [{project, score}] = await compileScores(raw, palette, { ...request, count: 1 });
    expect(score).toEqual(raw.candidates[0]);
    const [strings, drums, zither] = project.inputs.map(l => [...scoreRegions(l.player.score!, l.player.noiseSeed).values()]);
    expect(strings[0]!.velocityHigh).toBeLessThan(strings[1]!.velocityLow);
    expect(strings[2]!.articulation).toBe("original-soft");
    expect(drums[0]!.roundRobin).not.toBe(drums[1]!.roundRobin);
    expect(zither[0]!.articulation).toBe("slide-up");
    expect(Object.values(project.assets).every(a => a.reference && !a.channels.length)).toBe(true);
  });

  it("preserves editable expression through submission, revision and native save for synth and SC voices", async () => {
    const goal = { seconds: 3, count: 2, loop: false };
    expect(scoreFormat(goal).performance.expression.ranges.bend).toEqual([-1200, 1200]);
    for (const instrument of ["keys", "sc-saw-lead"]) {
      const expression = { touch: "legato", slide: -200, vibrato: 25, curve: [[0,0.4], [0.5,1], [1,0.6]] };
      const raw = { candidates: [[], [{expression}]].map(fields => ({
        name: "Part", bpm: 110, tracks: [{ name: "Voice", instrument, notes: [[0, 66, 1, 76, ...fields]] }],
      })) };
      const takes = await compileScores(raw, palette, goal);
      expect(takes.map(t => t.score)).toEqual(raw.candidates);
      const rendered = takes.map(t => renderProject(t.project).left);
      expect(rendered[1].some((v, i) => Math.abs(rendered[0][i] - v) > 0.01)).toBe(true);
      const restored = await unpackProject(await packProject(takes[1].project));
      expect(restored.inputs[0].player.score!.notes[0].expression).toEqual(expression);
      const replay = renderProject(restored).left;
      expect(replay.every((v, i) => v === rendered[1][i])).toBe(true);
    }
  });

  it("exposes real playable ranges without sound definitions or audio", async () => {
    expect(JSON.parse(JSON.stringify(palette))).toEqual({ instruments: palette.instruments });
    const ids = palette.instruments.map(v => v.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(["keys", "pad", "pluck", "bass", "sc-glide-whistle"]));
    for (const { id, low, high, kind } of palette.instruments) {
      const raw = response();
      Object.assign(raw.candidates[0].tracks[0], { instrument: id, notes: [[0, low, 1, 82], [2, high, 1, 88], [5, low, 2, 74]] });
      if (kind !== "synth") Reflect.deleteProperty(raw.candidates[0].tracks[0], "repeatBeats");
      const [{ project }] = await compileScores(raw, palette, request);
      expect(projectScoreIssues(project)).toEqual([]);
      if (kind !== "synth") {
        if (kind === "soundfont") expect(project.inputs[0].player.score!.instruments[0].soundFont).toBeDefined();
        expect(Object.values(project.assets).every(a => a.reference && !a.channels.length)).toBe(true);
        expect(Object.keys(project.assets).length).toBeGreaterThan(0);
        continue;
      }
      const part = project.inputs[0];
      const audio = renderProject({ ...project, inputs: [part], duration: 4 });
      expect(audio.left.subarray(0, 48000).some(x => Math.abs(x) > 0.005), id).toBe(true);
      expect(audio.left.subarray(48000, 96000).some(x => Math.abs(x) > 0.005), id).toBe(true);
    }
  });

  it("turns three model melodies into independent, portable scores and replays the selected WAV exactly", async () => {
    const raw = response();
    const results = await compileScores(raw, palette, request);
    expect(results).toHaveLength(3);
    const compact = { candidates: results.map(result => result.score) };
    expect(compact).toEqual(raw);
    expect(await compileScores(JSON.parse(JSON.stringify(compact)), palette, request)).toEqual(results);
    for (const [i, { project }] of results.entries()) {
      expect(project.inputs[0].player.score!.notes.map(n => n.midi)).toEqual(raw.candidates[i].tracks[0].notes.map(n => n[1]));
      expect(projectScoreIssues(parseProject(project))).toEqual([]);
      const heard = renderProject(project);
      expect(heard.sourcePeak).toBeLessThan(0.98);
      expect(heard.rms).toBeGreaterThan(0.025);
      expect(Math.abs(heard.left[0] - heard.left.at(-2)!)).toBeLessThan(0.001);
      const reopened = await unpackProject(await packProject(project));
      const exported = prepareExport(renderProject(reopened), { ...DEFAULT_EXPORT, loopOnly: true }, reopened.loopRegion);
      expect(exported.left.every((v, j) => v === heard.left[j])).toBe(true);
      expect(exported.right.every((v, j) => v === heard.right[j])).toBe(true);
      expect(exportWav(exported, false).byteLength).toBe(44 + 4 * heard.left.length);
    }
  });

  it.each([8, 15, 30, 60, 17.5])("fits %s seconds including partial repeats and natural endings", async seconds => {
    for (const loop of [true, false]) {
      const [{ project }] = await compileScores(response(), palette, { seconds, loop, count: 3 });
      expect(project.loopRegion).toEqual(loop ? { start: 0, end: seconds, crossfade: 0 } : undefined);
      expect(project.bpm).toBe(120);
      expect(projectScoreIssues(project)).toEqual([]);
      const audio = renderProject(project, 8000);
      expect(audio.left.length).toBe(seconds * 8000);
      expect(audio.left.subarray(-8000).some(x => Math.abs(x) > 0.01)).toBe(true);
      expect(Math.abs(audio.left.at(-2)!)).toBeLessThan(0.001);
    }
  });

  it("preserves explicitly composed endings and keeps compact patterns editable", async () => {
    const raw = response();
    const track = raw.candidates[0].tracks[0];
    Reflect.deleteProperty(track, "repeatBeats");
    track.notes.push([8, 67, 2, 85], [10, 64, 1, 80], [12, 60, 4, 65]);
    const [{ project }] = await compileScores(raw, palette, { ...request, loop: false });
    expect(project.inputs[0].loop).toBe(false);
    expect(project.inputs[0].player.score!.notes.at(-1)?.start).toBe(12);
    expect(project.inputs[1]).toMatchObject({ loop: true, duration: 8, sourceEnd: 4 });
    expect(projectScoreIssues(project)).toEqual([]);
  });

  it("keeps a single part, its rests and a five-note chord at the requested BPM without bar rounding", async () => {
    const solo = { name: "Rest", bpm: 120, tracks: [{
      name: "Chord", instrument: "keys", gain: 0.35, pan: -0.3,
      notes: [48, 52, 55, 59, 64].map(midi => [5.25, midi, 2.5, 77]),
    }] };
    const [{ project, score }] = await compileScores({ candidates: [solo] }, palette, { count: 1, seconds: 17, loop: false });
    expect(score).toEqual(solo);
    expect(project).toMatchObject({ bpm: 120, duration: 17, inputs: [{ start: 2.5, gain: 0.35, pan: -0.3 }] });
    const heard = renderProject(project, 8000);
    expect(heard.left).toHaveLength(17 * 8000);
    expect(heard.left.subarray(0, 21000).every(s => s === 0)).toBe(true);
    expect(heard.rms).toBeGreaterThan(0.001);
    expect(heard.left.subarray(40000).every(s => s === 0)).toBe(true);
  });

  it("supports non-four-beat repeating parts, long cues and more than four tracks within budget", async () => {
    const tracks = Array.from({ length: 5 }, (_, i) => ({
      name: String(i), instrument: "pluck", repeatBeats: 3.5,
      notes: [[i / 2, 60 + i, 0.2, 70]],
    }));
    const [{ project }] = await compileScores({ candidates: [{ name: "Seven", bpm: 94, tracks }] }, palette,
      { count: 1, seconds: 68.7, loop: true });
    expect(project.inputs).toHaveLength(5);
    expect(project.inputs[4].sourceEnd).toBeCloseTo(3.5 * 60 / 94);
    expect(project.bpm).toBe(94);
    expect(project.loopRegion?.end).toBe(68.7);
    expect(projectScoreIssues(project)).toEqual([]);
    const replay = await unpackProject(await packProject(project));
    const rendered = renderProject(replay, 8000);
    expect(rendered.left).toHaveLength(68.7 * 8000);
    expect(Math.abs(rendered.left.at(-1)!)).toBeLessThan(0.001);
  });

  it("keeps complete shared SoundFont references without loading PCM during submission", async () => {
    const instrument = "sc-lightweight-synth-piano";
    const track = { name: "Piano", instrument, notes: [[0, 60, 1.8, 64]] };
    const tracks = [track, { ...track, notes: [[0, 48, 1.8, 71]] }];
    const [{ project }] = await compileScores({ candidates: [{ name: "Piano", bpm: 120, tracks }] }, palette,
      { count: 1, seconds: 1, loop: false });
    expect(Object.keys(project.assets)).toEqual(Object.keys(palette.resolve(instrument)!.assets));
    expect(project.inputs[0].player.score!.notes[0].duration).toBe(1.8);
    expect(projectScoreIssues(project)).toEqual([]);
  });

  it("accepts a last note at the 10 ms clip boundary even for fractional seconds", async () => {
    const tracks = [{ name: "key", instrument: "keys", notes: [[16, 64, 0.02, 80]] }];
    const [{ project }] = await compileScores({ candidates: [{ name: "end", bpm: 120, tracks }] }, palette,
      { count: 1, seconds: 8.01, loop: false });
    expect(project.inputs[0].duration).toBeGreaterThanOrEqual(0.01);
    expect(project.inputs[0].player.score!.notes[0].duration).toBe(0.02);
  });
});

describe("untrusted AI response", () => {
  const invalid = (raw: unknown, code = "invalid", options: ScoreRequest = request) =>
    expect(compileScores(raw, palette, options)).rejects.toThrow("aiScore." + code);

  it("rejects bad techniques, unavailable keys and expression on one-shot hits", async () => {
    const one = { ...request, count: 1 };
    function sample(instrument: string, pitch: number, performance: unknown) {
      return { candidates: [{ name: "Cue", bpm: 120,
        tracks: [{name:"Voice", instrument, notes: [[0, pitch, 1, 70, performance]]}] }] };
    }
    await invalid(sample("keys", 60, { expression: { slide: 1201 } }), "invalid", one);
    await invalid(sample("keys", 60, { expression: { asset: "empty" } }), "invalid", one);
    await invalid(sample("keys", 60, { synth: "new" }), "invalid", one);
    await invalid(sample("keys", 60, { articulation: "unknown" }), "instrument", one);
    await invalid(sample("sc-violin", 54, { articulation: "original-soft" }), "instrument", one);
    const repaired = sample("sc-violin", 64, { articulation: "original-soft" });
    repaired.candidates[0].tracks[0].notes = [63, 64, 65, 66, 67, 68].map((pitch, i) =>
      [i, pitch, 1, 70, { articulation: "original-soft" }]);
    await expect(compileScores(repaired, palette, one)).resolves.toHaveLength(1);
    await invalid(sample("sc-steel-tongue-drum", 61, {}), "instrument", one);
    await invalid(sample("sc-electronic-drum-kit", 37, { expression: { vibrato: 18 } }), "instrument", one);
    const duplicate = [sample("keys", 60, {expression:{slide: -20, vibrato: 16}}),
      sample("keys", 60, {expression:{vibrato: 16, slide: -20, tremolo:0}})];
    await invalid({candidates:duplicate.flatMap(d => d.candidates)}, "duplicate", { ...request, count: 2 });
  });

  it("rejects missing, empty, oversized or injected parts atomically", async () => {
    const { candidates } = response();
    await invalid({ candidates: candidates.slice(0, 2) });
    await invalid({ candidates, assets: {} });
    await invalid({ candidates: [...candidates, candidates[0]] });
    const track = candidates[2].tracks[0];
    await invalid({ candidates }, "duration", { ...request, seconds: NaN });
    await invalid({ candidates }, "duration", { ...request, seconds: 120.1 });
    for (const patch of [{ notes: [] }, { notes: Array(257).fill([0, 60, 1, 85]) },
      { notes: [[1, 60, 1, 1], [1, 60, 1, 2]] }, { name: "   " }, { name: "a".repeat(65) },
      { pan: 1.01 }, { gain: -0.5 }, { gain: NaN }, { pan: "left" },
      { synth: { source: "unsafe" } }, { url: "https://invalid" }]) {
      candidates[2].tracks[0] = { ...track, ...patch };
      await invalid({ candidates });
    }
  });

  it("checks numeric bounds, available instruments, playable notes and pattern length", async () => {
    const raw = response();
    const track = raw.candidates[0].tracks[0];
    for (const bad of ["__proto__", "unknown", "bass"]) {
      track.instrument = bad;
      await invalid(raw, "instrument");
    }
    track.instrument = "keys";
    for (const note of [[0, 66, 0.5, 0], [0, 66, 0.5, 128], [0, 66, 0.5, 75.5], [0, 66, 0.5]]) {
      track.notes[0] = note;
      await invalid(raw);
    }
    for (const note of [[-1, 64, 1, 90], [0, 64, NaN, 90], [0, 64, 9, 90], [0, 64, 0, 90]]) {
      track.notes[0] = note;
      await invalid(raw, "duration");
    }
    track.notes[0] = [0, 64, 1, 90];
    for (const width of [0, 0.01, Infinity, 20]) {
      track.repeatBeats = width;
      await invalid(raw, "duration");
    }
    await invalid({ candidates: response().candidates.map(cue => ({ ...cue, bpm: "120" })) }, "duration");
  });

  it("allows the same pitches with different rhythms, instruments and accompaniment, rejects renamed copies", async () => {
    const a = response().candidates[0];
    const b = structuredClone(a);
    b.name = "Rename";
    b.tracks[0].name = "Solo";
    b.tracks[0].notes.reverse();
    const raw = { candidates: [a, b] };
    const two = { ...request, count: 2 };
    await invalid(raw, "duplicate", two);
    b.tracks[0].notes[0][0] = 6.875;
    expect(await compileScores(raw, palette, two)).toHaveLength(2);
    b.tracks[0].notes[0][0] = 7;
    b.tracks[0].instrument = "pluck";
    expect(await compileScores(raw, palette, two)).toHaveLength(2);
    b.tracks[0].instrument = "keys";
    b.tracks[1].notes[0][1] += 1;
    expect(await compileScores(raw, palette, two)).toHaveLength(2);
  });

  it("rejects a seemingly small score whose sustained voices exceed the actual renderer budget", async () => {
    const raw = response();
    Object.assign(raw.candidates[0].tracks[1], {
      instrument: "sc-warm-string-pad", repeatBeats: 120, notes: [[0, 62, 119, 82], [0, 65, 119, 82]],
    });
    await invalid(raw, "budget", { seconds: 60, loop: false, count: 3 });
    // All voices reuse one short recording, but each loop is a separate mix.
    Object.assign(raw.candidates[0].tracks[1], {
      instrument: "sc-violin", notes: Array.from({length: 16}, (_, i) => [i / 16, 55, 119, 24]),
    });
    await invalid(raw, "budget", { seconds: 60, loop: false, count: 3 });
  });

  it("rejects overflowing native budgets and mismatched candidate counts", async () => {
    const track = { name: "one", instrument: "sc-lightweight-synth-piano",
      notes: Array.from({ length: 16 }, (_, i) => [i / 16, 60, 2, 78]) };
    const raw = { candidates: [{ name: "cue", bpm: 120, tracks: [track] }] };
    for (const count of [0, 2, 4, 1.25]) await invalid(raw, "invalid", { ...request, count });
    const goal = { ...request, count: 1 };
    await invalid(raw, "budget", goal);
    track.notes.pop();
    expect(await compileScores(raw, palette, goal)).toHaveLength(1);
    const parts = Array.from({length: 17}, () => track);
    await invalid({ candidates: [{ name: "cue", bpm: 120, tracks: parts }] }, "invalid", goal);
    track.notes = Array.from({length: 220}, (_, i) => [i / 16, 60, 0.01, 78]);
    await invalid({ candidates: [{ name: "cue", bpm: 120, tracks: parts.slice(0,5) }] }, "budget", goal);
  });
});
