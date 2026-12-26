import { describe, expect, it } from "vitest";
import { expressionPlan, type NoteExpression } from "../src/noteExpression";
import {
  emptyScore, importNoteEvents, noteEndSeconds, requiredScoreAssets, renderScore,
  scoreIssues, scoreRegions, validateScore, type NoteEvent, type Score, type SampleRegion,
} from "../src/instruments";
import { encodeSamples, makeLayer, makeProject, parseProject } from "../src/model";
import { packProject, unpackProject } from "../src/resourcePackage";
import { prepareProjectSamples } from "../src/prepareSamples";
import { renderProject, encodeWav } from "../src/engine";

const rate = 8000;
const asset = (id: string, hz: number) => ({
  id, name: id, sampleRate: rate, channels: [
    encodeSamples(Float32Array.from({length: rate}, (_, i) => 0.2 * Math.sin(2 * Math.PI * hz * i / rate))),
  ],
});
const assets = {a: asset("a", 200), b: asset("b", 350)};
const region: SampleRegion = {
  id: "a", assetId: "a", rootMidi: 60, keyLow: 48, keyHigh: 72, velocityLow: 1, velocityHigh: 127,
  articulation: "normal", roundRobin: 0, tuneCents: 0, gainDb: 0, releaseSeconds: 0.1,
};
const note = (expression?: NoteExpression): NoteEvent => ({
  id: "note", instrumentId: "voice", start: 0, duration: 0.8, midi: 60, velocity: 100,
  articulation: "normal", ...(expression && { expression }),
});
function fixture(expression?: NoteExpression): Score {
  return {
    ...emptyScore(), bpm: 60, notes: [note(expression)],
    instruments: [{ id: "voice", name: "Tone", regions: [{ ...region }] }],
  };
}
const audio = (s: Score) => renderScore(s, assets, 1, rate, 42).left;
const energy = (signal: Float32Array, start: number, end: number) =>
  signal.subarray(start * rate, end * rate).reduce((sum, x) => sum + x * x, 0);
const crossings = (signal: Float32Array, start: number, end: number) =>
  signal.subarray(start * rate, end * rate).reduce((n, v, i, values) => n + Number(v > 0 && values[i - 1] <= 0), 0);

describe("note expression in the production voice renderer", () => {
  it("connects consecutive attacks, shortens detached gates and leaves hits alone", () => {
    const original = audio(fixture());
    const connected = audio(fixture({touch: "legato"}));
    const short = audio(fixture({touch: "staccato"}));
    expect(energy(connected, 0, 0.01)).toBeLessThan(energy(original, 0, 0.01) * 0.25);
    expect(energy(connected, 0.91, 0.94)).toBeGreaterThan(0);
    expect(energy(short, 0.43, 1)).toBe(0);
    expect(energy(short, 0, 0.3)).toBeGreaterThan(1);
    for (const setting of [{fixedPitch: true}, {playback: "one-shot"}]) {
      const s = fixture({touch: "staccato", bend: 200});
      Object.assign(s.instruments[0].regions[0], setting);
      const before = audio(s);
      delete s.notes[0].expression;
      expect(before).toEqual(audio(s));
    }
    expect(audio(fixture({slide: 0, bend: 0, rate: 3}))).toEqual(original);
  });

  it("moves pitch continuously, maps held times to the sample and catches a short recording", () => {
    const plain = fixture();
    const played = fixture({slide: -1200, bend: 1200});
    const original = audio(plain), expressed = audio(played);
    expect(crossings(expressed, 0, 0.07)).toBeLessThan(crossings(original, 0, 0.07));
    expect(crossings(expressed, 0.7, 0.78)).toBeGreaterThan(crossings(original, 0.7, 0.78));
    const rising = fixture({bend: 1200});
    rising.notes[0].duration = 0.85;
    expect(requiredScoreAssets(rising, assets, 42).get("a")).toBe(rate);
    expect(scoreIssues(rising, assets, 1)).toContainEqual({ noteId: "note", key: "score.noSustain" });
    expect(noteEndSeconds(rising.notes[0], region, assets, 60)).toBeLessThan(0.85);
    expect(energy(audio(rising), 0.86, 1)).toBe(0);
    const plan = expressionPlan({slide: 1200, bend: -1200, vibrato: 100, rate: 8}, 0.8);
    for (const time of [0.01, 0.2, 0.55, 0.79, 0.9, 1.2])
      expect(plan.outputAt(plan.sourceAt(time))).toBeCloseTo(time, 8);
  });

  it("applies crescendos, curves, vibrato and tremolo to an isolated note without touching its chord", () => {
    const s = fixture({swell: 0.9});
    const signal = audio(s);
    expect(energy(signal, 0.6, 0.8)).toBeGreaterThan(energy(signal, 0, 0.2) * 4);
    const moving = audio(fixture({curve: [[0, 1], [0.25, 0], [0.75, 0], [1, 1]]}));
    expect(energy(moving, 0.21, 0.59)).toBe(0);
    const tremolo = audio(fixture({tremolo: 1, rate: 5}));
    expect(energy(tremolo, 0.18, 0.22)).toBeGreaterThan(energy(tremolo, 0.08, 0.12) * 10);
    const vibrato = audio(fixture({vibrato: 90}));
    expect(vibrato.slice(0, 500)).toEqual(audio(fixture()).slice(0, 500));
    expect(vibrato.slice(2000, 2100)).not.toEqual(audio(fixture()).slice(2000, 2100));
    const other = fixture();
    other.notes[0].midi = 65;
    other.notes[0].id = "harmony";
    s.notes.push(other.notes[0]);
    const chord = audio(s);
    const separate = audio(other);
    expect(chord.every((v, i) => Math.abs(v - separate[i] - signal[i]) < 1e-7)).toBe(true);
  });

  it("uses the correct round-robin take and keeps PCM identical after packing, reopening and WAV encoding", async () => {
    const s = fixture({swell: -0.25, vibrato: 16, slide: -170, touch: "legato", curve: [[0, 1], [0.5, 1.2], [1, 0.9]]});
    s.instruments[0].regions.push({...region, id: "b", assetId: "b", roundRobin: 1});
    s.notes.push({...s.notes[0], id: "other", start: 1});
    const layer = makeLayer({type: "instrument", score: s, duration: 2, player: {noiseSeed: 42}});
    const p = {...makeProject("Study"), inputs: [layer], assets, duration: 2};
    const choices = scoreRegions(s, 42);
    const dry = renderScore(s, assets, 2, rate, 42).left;
    expect(choices.get("note")!.id).not.toBe(choices.get("other")!.id);
    expect(crossings(dry, 0.2, 0.4)).not.toBe(crossings(dry, 1.2, 1.4));
    const after = await prepareProjectSamples(await unpackProject(await packProject(p)));
    expect(after.inputs[0].player.score!.notes).toEqual(s.notes);
    const wav = encodeWav(renderProject(p, rate));
    expect(Buffer.from(encodeWav(renderProject(after, rate)))).toEqual(Buffer.from(wav));
  });

  it("rejects invalid performances at project and event boundaries and charges the render budget", () => {
    const s = fixture();
    const layer = makeLayer({type:"instrument",score:s,duration:1});
    for (const expression of [null, [], 1, {touch:"detached"}, {bend:1201}, {rate:1}, {vibrato:NaN},
      {curve:[[0,1],[1,2]]}, {curve:[[0,1],[0,0],[1,0]]}, {curve:[[0,0],[1,0]]},
      {curve:[[0,1]]}, {slide:"20"}, {code:"x"}, {tremolo:Infinity}, {swell:-1.1}]) {
      Object.assign(s.notes[0], {expression});
      expect(() => validateScore(s, assets)).toThrow("score.invalid");
      expect(() => parseProject({...makeProject("Bad"), inputs:[layer], assets})).toThrow("score.invalid");
      expect(() => importNoteEvents({schema:"momo.note-events/v1",notes:s.notes}, s, "voice", "normal")).toThrow("score.invalid");
    }
    for (const score of [fixture(), fixture({vibrato: 10})]) {
      expect(() => renderScore(score, assets, 1, rate, 42, {synthOperations: 59_999_999})).toThrow("error.renderBudget");
    }
  });
});
