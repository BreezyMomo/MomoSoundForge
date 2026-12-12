import { bundledEntries } from "../bundledLibrary";
import { assertRenderBudget } from "../engine";
import { language, t } from "../i18n";
import { beatsToSeconds, emptyScore, MAX_SCORE_NOTES, MAX_TOTAL_NOTES, type Instrument, type NoteEvent } from "../instruments";
import { clamp, makeLayer, makeProject, parseProject, SAMPLE_RATE, type Project } from "../model";
import { noteTrackDefinition, type InstrumentDefinition } from "../soundDefinitions";
import { compileAuthoredSynth } from "../supercollider/authoredSynth";
import { BASIC_SYNTH } from "../synthesizers";

export type ScoreRequest = { seconds: number; loop: boolean };
type Hit = [beat: number, midi: number, beats: number, velocity: number];
type Track = { name: string; instrument: string; notes: Hit[]; repeatBeats?: number };
type Candidate = { name: string; bpm: number; tracks: Track[] };

export const scoreFormat = {
  output: { candidates: [{ name: "title", bpm: 120, tracks: [
    { name: "lead", instrument: "keys", repeatBeats: 4, notes: [[0, 64, 1, 88], [1, 67, 1, 76], [2, 72, 1.75, 80]] },
    { name: "low", instrument: "bass", repeatBeats: 4, notes: [[0, 48, 1.8, 76], [2, 43, 1.8, 68]] },
  ] }] },
  candidates: "Write exactly 3 new cues with distinct melodic intervals. Example shows one candidate. Only these fields. Names 1–64 characters.",
  time: "4/4. BPM 20–300, adjusted to round(seconds*bpm/240) whole bars. Start in bar 1 and play into the last bar.",
  tracks: "2–4 per cue. Put melody first with at least 3 notes, varied pitches, no simultaneous attacks. Use only listed instrument IDs.",
  notes: "[beat from 0, integer MIDI within range, duration in beats >=0.0625, integer velocity 1–127]. Up to 256 per track, 4 voices at once.",
  repeatBeats: "Optional pattern length in beats (4,8,12,16... up to total beats). Write only that pattern. It repeats to target duration, cutting the final repeat if needed. Omit for a through-composed part.",
  ending: "All notes must fit their pattern or cue. For a loop, connect back to bar 1. Otherwise cadence and let the last note ring out.",
  cost: "Prefer 8–16 beat phrases. Use at most one sc- instrument in a sparse pattern. Hold sc- pads for at least 1.2 s. Use keys, pluck, pad or bass for long parts and chords.",
};

type Voice = { instrument: Instrument; gain: number; cost: number };

// Only a short list of names and playable ranges goes to the model. Keep
// validated, complete definitions in the session that requested the score.
export async function scorePalette() {
  const voices = new Map<string, Voice>();
  const patches = [
    ["keys", "chime", 45, 96, "triangle", 0.008, 1.35, 0.10, 4500, 0.25],
    ["pluck", "pluck", 36, 96, "triangle", 0.004, 2.85, 0.08, 2500, 0.16],
    ["pad", "soft", 36, 88, "sine", 0.078, 0.55, 0.15, 1250, 0.12],
    ["bass", "warm", 24, 64, "sine", 0.012, 0.95, 0.09, 850, 0.55],
  ] as const;
  for (const [id, label, low, high, wave, attack, decay, release, cutoff, drive] of patches) {
    const { instrument } = noteTrackDefinition({
      ...BASIC_SYNTH, id, name: t("moodScore." + label),
      defaults: { ...BASIC_SYNTH.defaults, wave, attack, decay, release, cutoff, drive },
    });
    instrument.id = id;
    instrument.keyRange = { low, high };
    Object.assign(instrument.regions[0], { id, keyLow: low, keyHigh: high, releaseSeconds: release });
    voices.set(id, { instrument, gain: id === "pad" ? 0.16 : 0.28, cost: 4 });
  }

  // No recording downloads or incomplete instruments. Only offer a single
  // continuous, velocity-independent pitch range that a MIDI tuple can address.
  const english = language.interfaceLanguage() === "en";
  for (const entry of bundledEntries) {
    if (entry.kind !== "instrument" || entry.generation !== "synth") continue;
    const resource = await entry.load(english).catch(() => undefined);
    if (resource?.kind !== "instrument") continue;
    const { assets, instrument } = resource.payload as InstrumentDefinition;
    const [r] = instrument.regions;
    const program = r.synth?.scProgram;
    if (Object.keys(assets).length || instrument.regions.length !== 1 || program?.voice !== "authored-v1" ||
      r.fixedPitch || r.playback === "one-shot" || r.velocityLow !== 1 || r.velocityHigh !== 127) continue;
    const cost = Math.max(12, compileAuthoredSynth(program.source).graph.units.length);
    voices.set(entry.id, { instrument: { ...instrument, name: resource.name }, gain: 1, cost });
  }
  const instruments = Array.from(voices, ([id, { instrument }]) => {
    const [{ keyLow: low, keyHigh: high }] = instrument.regions;
    return { id, name: instrument.name, low, high };
  });
  return { instruments, resolve: (id: string) => voices.get(id) };
}
type Palette = Awaited<ReturnType<typeof scorePalette>>;

function fail(code: "invalid" | "instrument" | "duplicate" | "duration" = "invalid"): never {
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

function readTrack(raw: unknown, total: number, palette: Palette, melody: boolean): Track {
  const { name, instrument, repeatBeats, notes } = fields(raw, ["name", "instrument", "repeatBeats", "notes"]);
  if (typeof instrument !== "string" || instrument.length > 120) fail("instrument");
  const voice = palette.resolve(instrument);
  if (!voice) fail("instrument");
  const [range] = voice.instrument.regions;
  if (repeatBeats !== undefined && (typeof repeatBeats !== "number" || !Number.isInteger(repeatBeats) ||
    repeatBeats < 4 || repeatBeats > total || repeatBeats % 4)) fail("duration");
  if (!Array.isArray(notes) || notes.length < (melody ? 3 : 1) || notes.length > MAX_SCORE_NOTES) fail();
  const hits = Array.from(notes, (note): Hit => {
    if (!Array.isArray(note) || note.length !== 4) fail();
    const [start, midi, length, velocity] = note;
    if (!Number.isInteger(midi) || midi < range.keyLow || midi > range.keyHigh) fail("instrument");
    if (!Number.isInteger(velocity) || velocity < 1 || velocity > 127) fail();
    if (!Number.isFinite(start) || !Number.isFinite(length) || start < 0 || length < 0.0625 ||
      start + length > (repeatBeats ?? total) + 1e-6) fail("duration");
    return [start, midi, length, velocity];
  }).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let active: Hit[] = [];
  for (const hit of hits) {
    active = active.filter(([beat, , length]) => beat + length > hit[0] + 1e-6);
    if (active.length >= 4 || active.some(([beat, midi]) => beat === hit[0] && (melody || midi === hit[1]))) fail();
    active.push(hit);
  }
  if (melody && hits.every(hit => hit[1] === hits[0][1])) fail();
  return { name: nameOf(name), instrument, ...(repeatBeats !== undefined && { repeatBeats }), notes: hits };
}

// Normalize pitch, tempo, dynamics, and any written-out repetitions. Changing
// the key, orchestration or name doesn't make a new tune.
function motif({ notes }: Track) {
  const line = notes.map(note => note[1] - notes[0][1]);
  for (let n = 1; n < line.length; n++) {
    if (line.length % n === 0 && line.every((v, i) => v === line[i % n])) return line.slice(0, n).join();
  }
  return line.join();
}

function compile(raw: unknown, palette: Palette, { seconds, loop }: ScoreRequest) {
  const { name, bpm: tempo, tracks: parts } = fields(raw, ["name", "bpm", "tracks"]);
  if (typeof tempo !== "number" || !Number.isFinite(tempo) || tempo < 20 || tempo > 300) fail("duration");
  if (!Array.isArray(parts) || parts.length < 2 || parts.length > 4) fail();
  const bars = clamp(Math.round(seconds * tempo / 240), Math.ceil(seconds * 20 / 240), Math.floor(seconds * 300 / 240));
  const bpm = bars * 240 / seconds;
  const total = bars * 4;
  const tracks = Array.from(parts, (part, i) => readTrack(part, total, palette, !i));
  const score: Candidate = { name: nameOf(name), bpm, tracks };
  if (tracks.reduce((sum, track) => sum + track.notes.length, 0) > MAX_TOTAL_NOTES) fail();
  if (!tracks.some(track => track.notes[0][0] < 4) || !tracks.some(track => {
    const width = track.repeatBeats ?? total;
    return track.notes.some(([beat, , length]) => {
      const last = beat + (Math.ceil((total - beat) / width) - 1) * width;
      return last + length > total - 4;
    });
  })) fail("duration");

  let operations = 0;
  const inputs = tracks.map((track, part) => {
    const voice = palette.resolve(track.instrument)!;
    const instrument = structuredClone(voice.instrument);
    const [region] = instrument.regions;
    const width = track.repeatBeats ?? total;
    const duration = beatsToSeconds(width, bpm);
    const repeated = width < total;
    // Keep the attack at the written beat and fit the release inside the
    // playable source. Never alter an instrument shared by another candidate.
    const remaining = beatsToSeconds(width - track.notes.at(-1)![0], bpm);
    region.releaseSeconds = Math.min(region.releaseSeconds, remaining - Math.min(0.045, remaining * 0.45));
    const lastOff = width - region.releaseSeconds * bpm / 60;
    const id = "part-" + part;
    const notes = track.notes.map(([start, midi, length, velocity], i): NoteEvent => {
      const held = Math.min(length, lastOff - start);
      const frames = Math.ceil((beatsToSeconds(held, bpm) + region.releaseSeconds) * SAMPLE_RATE);
      operations += frames * voice.cost;
      if (operations > 60_000_000) fail(); // Same synth work limit as renderScore.
      return { id: id + "-" + i, start, midi, duration: held, velocity,
        instrumentId: instrument.id, articulation: region.articulation };
    });
    const gain = voice.gain * (part ? 0.8 : 1);
    // Layer looping keeps one editable pattern even for a one-minute cue.
    // A partial final cycle needs its own fade at the clip boundary.
    const fade = loop ? 0.025 : 0.28;
    return makeLayer({
      id, name: track.name, type: "instrument", score: { ...emptyScore(), bpm, instruments: [instrument], notes },
      duration: seconds, sourceEnd: duration, player: { duration }, loop: repeated,
      gain, pan: [0.06, -0.18, 0, 0.2][part], attack: 0.003, release: repeated ? 0.025 : fade, decay: 0, cutoff: 22000,
      ...(repeated && (!loop || total % width) && { automation: { gain: [
        { time: 1 - fade / seconds, value: gain }, { time: 1, value: 0 },
      ] } }),
    });
  });
  const project: Project = {
    ...makeProject(score.name), bpm, duration: seconds, inputs,
    ...(loop && { loopRegion: { start: 0, end: seconds, crossfade: 0 } }),
  };
  try {
    assertRenderBudget(project);
    return { project: parseProject(project), score };
  } catch {
    fail();
  }
}

export async function compileScores(raw: unknown, palette: Palette, request: ScoreRequest) {
  if (!request || !Number.isFinite(request.seconds) || request.seconds < 8 || request.seconds > 60 ||
      typeof request.loop !== "boolean") fail("duration");
  const { candidates } = fields(raw, ["candidates"]);
  if (!Array.isArray(candidates) || candidates.length !== 3) fail();
  const results = Array.from(candidates, candidate => compile(candidate, palette, request));
  if (new Set(results.map(({ score }) => motif(score.tracks[0]))).size !== 3) fail("duplicate");
  return results;
}
