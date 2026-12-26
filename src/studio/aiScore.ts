import { assertRenderBudget } from "../engine";
import {
  beatsToSeconds, emptyScore, MAX_SCORE_NOTES, MAX_TOTAL_NOTES,
  expressionWork, noteEndSeconds, notePerformance, requiredScoreAssets, sampleVoiceCost,
  scoreIssues, scoreRegions, soundFontFrame, type NoteEvent,
} from "../instruments";
import { makeLayer, makeProject, MAX_ASSET_BYTES, parseProject, SAMPLE_RATE, type Project } from "../model";
import { activeExpression, isNoteExpression, NOTE_EXPRESSION_SCHEMA, type NoteExpression } from "../noteExpression";
import { SOUND_FONT_RATE } from "../soundfont/runtime";
import type { Palette } from "./aiScorePalette";
export { scorePalette } from "./aiScorePalette";

export type ScoreRequest = { seconds: number; loop: boolean; count: number };
type Performance = { articulation?: string; expression?: NoteExpression };
type Hit = [beat: number, midi: number, beats: number, velocity: number, performance?: Performance];
type Track = {
  name: string; instrument: string; notes: Hit[]; repeatBeats?: number;
  gain?: number; pan?: number;
};
type Candidate = { name: string; bpm: number; tracks: Track[] };

export const isScoreDuration = (seconds: number) =>
  Number.isFinite(seconds) && seconds >= 1 && seconds <= 120;

export function scoreFormat({ seconds, count, loop }: ScoreRequest) {
  return {
    output: { candidates: [{ name: "title", bpm: 120, tracks: [
      { name: "part", instrument: "keys", notes: [[0, 64, 0.5, 82]] },
    ] }] },
    candidates: `Return exactly ${count} original score(s). Example shows syntax only. Names 1–64 characters.`,
    time: `Keep the chosen BPM (20–300). Available quarter-note beats = ${seconds} * bpm / 60. Any grouping, rests and offbeats are valid.`,
    tracks: "1–16 tracks in any order. Use listed instrument IDs and ranges. Optional gain 0–1.5 and pan -1 (left) to 1 (right).",
    notes: "[start beat from 0, integer MIDI, duration in beats >=0.005, integer velocity 1–127, optional performance]. Up to 256 notes per track, 1024 per score. Chords allowed. No duplicate key at the same onset within one track.",
    performance: {
      articulation: "Optional articulation ID from this instrument. Otherwise use defaultArticulation. Bands are [low MIDI, high MIDI, low velocity, high velocity, mode]. Match both ranges inclusively. Use pad MIDI for drums. Round-robin takes alternate automatically.",
      expression: NOTE_EXPRESSION_SCHEMA,
      example: [0, 64, 1, 84, { expression: { slide: -120, swell: 0.35, vibrato: 14 } }],
      usage: "Only add expression to gate bands, never hits. Use it selectively: each expressive voice renders independently.",
    },
    repeatBeats: "Optional pattern duration in beats, at least 0.0625. Write one cycle only. It repeats to the target time. Allow release space: synth gates may end early and sample tails fade at the boundary. The last cycle can be partial.",
    ending: "Keep notes inside their pattern or cue. Allow space for releases. " +
      (loop ? "The end connects to the start." : "End naturally within the requested time."),
    cost: "Rendering is bounded. Use repeatBeats for repeated material. Long simultaneous voices, especially procedural synths, and many different samples cost more.",
  };
}

function fail(code: "invalid" | "instrument" | "duplicate" | "duration" | "budget" = "invalid"): never {
  throw Error("aiScore." + code);
}

function fields(value: unknown, allowed: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
    Object.keys(value).some(k => !allowed.includes(k))) fail();
  return value as Record<string, unknown>;
}

function nameOf(value: unknown) {
  if (typeof value !== "string" || value.length > 64 || !value.trim() || /[\x00-\x1f\x7f]/.test(value)) fail();
  return value.trim();
}

function readTrack(raw: unknown, total: number, palette: Palette): Track {
  const { name, instrument, repeatBeats, notes, gain, pan } = fields(raw, ["name", "instrument", "repeatBeats", "notes", "gain", "pan"]);
  if (typeof instrument !== "string" || instrument.length > 120) fail("instrument");
  const voice = palette.resolve(instrument);
  if (!voice) fail("instrument");
  if (gain !== undefined && (typeof gain !== "number" || !Number.isFinite(gain) || gain < 0 || gain > 1.5)) fail();
  if (pan !== undefined && (typeof pan !== "number" || !Number.isFinite(pan) || Math.abs(pan) > 1)) fail();
  if (repeatBeats !== undefined && (typeof repeatBeats !== "number" || !Number.isFinite(repeatBeats) ||
    repeatBeats < 0.0625 || repeatBeats > total + 1e-6)) fail("duration");
  if (!Array.isArray(notes) || !notes.length || notes.length > MAX_SCORE_NOTES) fail();
  const hits = Array.from(notes, (note): Hit => {
    if (!Array.isArray(note) || (note.length !== 4 && note.length !== 5)) fail();
    const [start, midi, length, velocity] = note;
    if (!Number.isInteger(midi) || midi < voice.low || midi > voice.high) fail("instrument");
    if (!Number.isInteger(velocity) || velocity < 1 || velocity > 127) fail();
    if (!Number.isFinite(start) || !Number.isFinite(length) || start < 0 || length < 0.005 ||
      start + length > (repeatBeats ?? total) + 1e-6) fail("duration");
    if (note.length === 4) return [start, midi, length, velocity];
    const { articulation, expression } = fields(note[4], ["articulation", "expression"]);
    if (articulation !== undefined && (typeof articulation !== "string" ||
      !voice.instrument.regions.some(r => r.articulation === articulation))) fail("instrument");
    if (expression !== undefined && !isNoteExpression(expression)) fail();
    return [start, midi, length, velocity, {
      ...(articulation !== undefined && { articulation }),
      ...(expression !== undefined && { expression: structuredClone(expression) }),
    }];
  }).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (let i = 1; i < hits.length; i++) {
    if (hits[i-1][0] === hits[i][0] && hits[i-1][1] === hits[i][1]) fail();
  }
  return {
    name: nameOf(name), instrument, notes: hits,
    ...(repeatBeats !== undefined && { repeatBeats }),
    ...(gain !== undefined && { gain }), ...(pan !== undefined && { pan }),
  };
}

// Reject copies of the performance, not variations on the same tune. Ignore
// display names and order. Include all parts and their effective mix settings.
function performanceKey({ inputs, bpm }: Project, tracks: Track[]) {
  return JSON.stringify([bpm, inputs.map((layer, index) => {
    const score = layer.player.score!;
    return JSON.stringify([
      tracks[index].instrument, layer.start, layer.gain, layer.pan, layer.loop ? layer.sourceEnd : null,
      score.notes.map(n => [n.start, n.midi, n.duration, n.velocity, n.articulation, activeExpression(n.expression)]),
    ]);
  }).sort()]);
}

// FluidSynth needs a separate non-percussion channel for every simultaneous
// retrigger of the same key. Count overlaps at the engine's actual frame rate.
function checkUnisons(notes: NoteEvent[], bpm: number) {
  const ends = new Map<number, number[]>();
  for (const note of notes) {
    const start = soundFontFrame(note.start, bpm);
    const held = (ends.get(note.midi) ?? []).filter(end => end > start);
    if (held.length >= 15) fail("budget");
    held.push(Math.max(start + 1, soundFontFrame(note.start + note.duration, bpm)));
    ends.set(note.midi, held);
  }
}

function compile(raw: unknown, palette: Palette, { seconds, loop }: ScoreRequest) {
  const { name, bpm, tracks: parts } = fields(raw, ["name", "bpm", "tracks"]);
  if (typeof bpm !== "number" || !Number.isFinite(bpm) || bpm < 20 || bpm > 300) fail("duration");
  if (!Array.isArray(parts) || !parts.length || parts.length > 16) fail();
  const total = seconds * bpm / 60;
  const tracks = Array.from(parts, part => readTrack(part, total, palette));
  const score: Candidate = { name: nameOf(name), bpm, tracks };
  if (tracks.every(track => track.gain === 0)) fail();
  if (tracks.reduce((sum, track) => sum + track.notes.length, 0) > MAX_TOTAL_NOTES) fail("budget");

  const project = makeProject(score.name);
  project.bpm = bpm;
  project.duration = seconds;
  if (loop) project.loopRegion = { start: 0, end: seconds, crossfade: 0 };
  let operations = 0;
  const needed = new Map<string, number>();
  const channels = (id: string) => {
    const ref = project.assets[id].reference;
    return ref?.schema === "momo.audio-reference/v1" ? ref.channelCount : 2;
  };
  let shortSamples = 0;
  project.inputs = tracks.map((track, part) => {
    const voice = palette.resolve(track.instrument)!;
    const instrument = structuredClone(voice.instrument);
    Object.assign(project.assets, voice.assets);
    const repeated = track.repeatBeats !== undefined && track.repeatBeats < total - 1e-6;
    // Don't render minutes of silent buffers for a part that enters late.
    // Leave one frame of margin for decimal durations at the 10 ms clip minimum.
    const lastStart = (seconds - 0.01 - 1 / SAMPLE_RATE) * bpm / 60;
    const offset = repeated ? 0 : Math.floor(Math.min(track.notes[0][0], lastStart));
    const start = beatsToSeconds(offset, bpm);
    const width = repeated ? beatsToSeconds(track.repeatBeats!, bpm) : seconds - start;
    const id = "part-" + part;
    const notes = track.notes.map(([beat, midi, duration, velocity, performance], i): NoteEvent => ({
      id: id + "-" + i, start: beat - offset, midi, duration, velocity,
      instrumentId: instrument.id, articulation: performance?.articulation ?? voice.articulation,
      ...(performance?.expression && { expression: structuredClone(performance.expression) }),
    }));
    // For a repeating synth, fit the final gate and its release inside one
    // cycle. Never alter the palette, or shorten a non-repeated ending.
    if (repeated && instrument.regions.length === 1 && instrument.regions[0].synth &&
      instrument.regions[0].playback !== "one-shot") {
      const region = instrument.regions[0];
      const remaining = width - beatsToSeconds(notes.at(-1)!.start, bpm);
      region.releaseSeconds = Math.min(region.releaseSeconds, Math.max(0.005, remaining * 0.55));
      const lastOff = (width - region.releaseSeconds) * bpm / 60;
      for (const n of notes) n.duration = Math.max(0.005, Math.min(n.duration, lastOff - n.start));
    }
    const sheet = { ...emptyScore(), bpm, instruments: [instrument], notes };
    const regions = scoreRegions(sheet, project.seed);
    for (const [id, frames] of requiredScoreAssets(sheet, project.assets, project.seed))
      needed.set(id, Math.max(needed.get(id) ?? 0, frames));
    const sharedMidi: NoteEvent[] = [];
    let tail = 0;
    for (const note of notes) {
      const region = regions.get(note.id);
      if (!region) fail("instrument");
      const end = noteEndSeconds(note, region, project.assets, bpm);
      tail = Math.max(tail, end);
      const plan = notePerformance(note, region, bpm);
      if (!plan && activeExpression(note.expression)) fail("instrument");
      const span = end - beatsToSeconds(note.start, bpm);
      let frames = Math.ceil(span * SAMPLE_RATE);
      if (plan) {
        const work = expressionWork(plan, frames, SAMPLE_RATE, instrument.soundFont, project.assets);
        operations += work.operations;
        frames = work.sourceFrames;
      }
      if (instrument.soundFont) {
        if (plan) operations += Math.ceil(frames * SOUND_FONT_RATE / SAMPLE_RATE) * voice.cost;
        else sharedMidi.push(note);
      } else if (region.synth) {
        operations += frames * voice.cost;
      } else {
        const asset = project.assets[region.assetId];
        operations += frames * sampleVoiceCost(region, asset.sampleRate, channels(asset.id));
      }
    }
    // One-off cues can crop the source at the requested boundary while
    // retaining the full release. Repeats fade the source at each wrap.
    const source = repeated ? width : Math.max(0.01, tail);
    const sourceEnd = Math.min(source, width);
    if (sharedMidi.length) {
      checkUnisons(sharedMidi, bpm);
      operations += Math.ceil(Math.round(source * SAMPLE_RATE) * (SOUND_FONT_RATE / SAMPLE_RATE)) * voice.cost;
    }
    shortSamples += scoreIssues(sheet, project.assets, source, project.seed).filter(i => i.key === "score.noSustain").length;
    if (operations > 60_000_000) fail("budget");
    const gain = track.gain ?? voice.gain;
    const duration = repeated ? seconds : sourceEnd;
    const fade = Math.min(loop ? 0.025 : 0.28, duration / 3);
    const cycles = seconds / width;
    const cropped = source > sourceEnd || (repeated && (!loop || Math.abs(cycles - Math.round(cycles)) > 1e-6));
    return makeLayer({
      id, name: track.name, type: "instrument", score: sheet,
      start, duration, sourceEnd, player: { duration: source, noiseSeed: project.seed }, loop: repeated,
      gain, pan: track.pan ?? 0, attack: 0.003, release: Math.min(source / 3, 0.025), decay: 0, cutoff: 22000,
      ...(cropped && { automation: { gain: [
        { time: 1 - fade / duration, value: gain }, { time: 1, value: 0 },
      ] } }),
    });
  });

  // Persist the whole instrument. Only the prefixes selected by this exact
  // performance consume the PCM working budget (all samples for a SoundFont).
  let bytes = 0;
  for (const [id, frames] of needed) {
    bytes += Math.ceil(frames * 4 / 3) * 3 * channels(id);
  }
  if (bytes > MAX_ASSET_BYTES || Object.keys(project.assets).length > 512) fail("budget");
  try {
    assertRenderBudget(project);
    return { project: parseProject(project), score, shortSamples };
  } catch (error) {
    fail(error instanceof Error && error.message === "error.renderBudget" ? "budget" : "invalid");
  }
}

export async function compileScores(raw: unknown, palette: Palette, request: ScoreRequest) {
  if (!request || !isScoreDuration(request.seconds) || typeof request.loop !== "boolean") fail("duration");
  const { candidates } = fields(raw, ["candidates"]);
  if (!Number.isInteger(request.count) || request.count < 1 || request.count > 3 ||
    !Array.isArray(candidates) || candidates.length !== request.count) fail();
  const results = Array.from(candidates, candidate => compile(candidate, palette, request));
  if (new Set(results.map(({ project, score }) => performanceKey(project, score.tracks))).size !== request.count) fail("duplicate");
  return results;
}
