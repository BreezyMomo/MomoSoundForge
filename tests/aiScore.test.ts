import { readFile } from "node:fs/promises";
import { beforeAll, describe, expect, it } from "vitest";
import { projectScoreIssues } from "../src/aiAuthoring";
import { renderProject } from "../src/engine";
import { DEFAULT_EXPORT, exportWav, prepareExport } from "../src/exportAudio";
import { parseProject } from "../src/model";
import { packProject, unpackProject } from "../src/resourcePackage";
import { compileScores, scorePalette, type ScoreRequest } from "../src/studio/aiScore";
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
const request = { seconds: 8, loop: true };
beforeAll(async () => {
  await prepareScEngine(async () => Uint8Array.from(
    await readFile("node_modules/supersonic-scsynth-core/wasm/clockwork-scsynth.wasm"),
  ).buffer);
  palette = await scorePalette();
});

describe("AI score exchange", () => {
  it("exposes real playable ranges without sound definitions or audio", async () => {
    expect(JSON.parse(JSON.stringify(palette))).toEqual({ instruments: palette.instruments });
    const ids = palette.instruments.map(v => v.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(["keys", "pad", "pluck", "bass", "sc-glide-whistle"]));
    for (const { id, low, high } of palette.instruments) {
      const raw = response();
      Object.assign(raw.candidates[0].tracks[0], { instrument: id, notes: [[0, low, 1, 82], [2, high, 1, 88], [5, low, 2, 74]] });
      const [{ project }] = await compileScores(raw, palette, request);
      expect(projectScoreIssues(project)).toEqual([]);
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
      const [{ project }] = await compileScores(response(), palette, { seconds, loop });
      expect(project.loopRegion).toEqual(loop ? { start: 0, end: seconds, crossfade: 0 } : undefined);
      expect(project.bpm! * seconds / 240).toBeCloseTo(Math.round(seconds / 2));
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
});

describe("untrusted AI response", () => {
  const invalid = (raw: unknown, code = "invalid", options: ScoreRequest = request) =>
    expect(compileScores(raw, palette, options)).rejects.toThrow("aiScore." + code);

  it("rejects missing, empty, oversized or injected parts atomically", async () => {
    const { candidates } = response();
    await invalid({ candidates: candidates.slice(0, 2) });
    await invalid({ candidates, assets: {} });
    await invalid({ candidates: [...candidates, candidates[0]] });
    const track = candidates[2].tracks[0];
    await invalid({ candidates }, "duration", { seconds: NaN, loop: true });
    await invalid({ candidates }, "duration", { seconds: 60.1, loop: true });
    for (const patch of [{ notes: [] }, { notes: Array(257).fill([0, 60, 1, 85]) },
      { notes: [[1, 60, 1, 1], [1, 61, 1, 2], [1, 62, 1, 3]] }, { name: "   " }, { name: "a".repeat(65) },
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
    for (const width of [0, 6, Infinity, 20]) {
      track.repeatBeats = width;
      await invalid(raw, "duration");
    }
    await invalid({ candidates: response().candidates.map(cue => ({ ...cue, bpm: "120" })) }, "duration");
  });

  it("detects a transposed copy even across renamed, retimed, revoiced and fully written-out repeats", async () => {
    const raw = response();
    const track = raw.candidates[1].tracks[0];
    track.repeatBeats = 16;
    track.notes = [0, 8].flatMap(offset => raw.candidates[0].tracks[0].notes.map(
      ([start, midi, length]) => [start + offset, midi + 4, length / 2, 66],
    )).reverse();
    await invalid(raw, "duplicate");
  });

  it("rejects a seemingly small score whose sustained voices exceed the actual renderer budget", async () => {
    const raw = response();
    Object.assign(raw.candidates[0].tracks[1], {
      instrument: "sc-warm-string-pad", repeatBeats: 120, notes: [[0, 62, 119, 82], [0, 65, 119, 82]],
    });
    await invalid(raw, "invalid", { seconds: 60, loop: false });
  });
});
