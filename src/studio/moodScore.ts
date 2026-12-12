import { t } from "../i18n";
import { beatsToSeconds, emptyScore, type NoteEvent } from "../instruments";
import { makeLayer, makeProject, type Project } from "../model";
import { noteTrackDefinition } from "../soundDefinitions";
import { BASIC_SYNTH } from "../synthesizers";
import { affectAxes, feelings, sceneFeelings, type ReferenceClip } from "./referenceClips";

export type ReferenceProfile = { arousal: number; valence: number };

export function referenceProfile(track: ReferenceClip): ReferenceProfile {
  return {
    arousal: track.affect[affectAxes.indexOf("arousal")] ?? 5,
    valence: track.affect[affectAxes.indexOf("valence")] ?? 5,
  };
}

// Spread out the many ratings near 5 while limiting the extremes to ±1.
function contrast(rating: number) {
  if (!Number.isFinite(rating) || rating < 1 || rating > 9) throw Error("score.invalid");
  const offset = rating - 5;
  return offset / (2 + Math.abs(offset) / 2);
}

// Each track carries its oscillator settings. Reference audio stays in the map
// player and is never transcribed or used as an instrument.
const tones = {
  chime: { wave: "sine", attack: 0.006, decay: 2.1, release: 0.13, cutoff: 4500, drive: 0.18 },
  pluck: { wave: "triangle", attack: 0.005, decay: 2.8, release: 0.09, cutoff: 2500, drive: 0.14 },
  soft:  { wave: "sine", attack: 0.076, decay: 0.7, release: 0.13, cutoff: 1600, drive: 0.08 },
  reed:  { wave: "triangle", attack: 0.045, decay: 0.8, release: 0.12, cutoff: 1500, drive: 0.28 },
  brass: { wave: "triangle", attack: 0.021, decay: 0.85, release: 0.09, cutoff: 3300, drive: 0.18 },
  pulse: { wave: "triangle", attack: 0.008, decay: 1.6, release: 0.06, cutoff: 720, drive: 0.46 },
  warm:  { wave: "sine", attack: 0.028, decay: 0.7, release: 0.13, cutoff: 850, drive: 0.48 },
} as const;
type Tone = keyof typeof tones;
// Subtle movement for held notes and a short-lived high partial in the chime.
// Fold constants up front to keep sixteen bars within the engine's expression budget.
const angle = (2 * Math.PI) + "*phase";
const leadTones = {
  chime: (color: number) => `sin(${angle} + ${1.05 * color}*exp(-18*t)*sin(${6 * Math.PI}*phase))`,
  soft: () => `sin(${angle} + 0.17*sin(29*t))`,
  reed: (color: number) => `sin(${angle} + ${0.51 * color}*sin(${angle}))`,
  brass: (color: number) => `sin(${angle} + ${0.85 * color}*sin(${angle}))`,
};
type Eighths = [number, number, number, number, number, number, number, number];
type Bar = [bass: number, chord: [number, number, number], sparse: Eighths, busy: Eighths];
type Sketch = {
  bpm: number;
  voices: [keyof typeof leadTones, Tone, Tone];
  rhythm: "skip" | "flow" | "pulse" | "march";
  bars: [Bar, Bar, Bar, Bar];
};

// Original four-bar phrases. Each bar holds a bass, a voiced chord and two
// performances of a motif. Zero leaves space for the preceding note to ring.
const sketches = {
  joy: {
    bpm: 120, voices: ["chime", "pluck", "pulse"], rhythm: "skip",
    bars: [
      [43, [55, 59, 62], [71, 0, 74, 76, 0, 0, 74, 0], [71, 0, 74, 76, 0, 74, 71, 69]],
      [40, [55, 59, 64], [71, 0, 0, 67, 0, 0, 69, 0], [71, 0, 69, 67, 0, 66, 67, 69]],
      [48, [55, 60, 64], [72, 0, 76, 79, 0, 0, 76, 0], [72, 0, 76, 79, 0, 76, 74, 72]],
      [38, [54, 57, 62], [74, 0, 0, 69, 0, 0, 66, 69], [74, 0, 72, 69, 0, 66, 69, 74]],
    ],
  },
  calm: {
    bpm: 72, voices: ["soft", "pluck", "warm"], rhythm: "flow",
    bars: [
      [38, [57, 62, 66], [69, 0, 0, 0, 66, 0, 69, 0], [69, 0, 71, 69, 66, 0, 64, 66]],
      [37, [57, 61, 64], [64, 0, 0, 0, 0, 0, 66, 0], [64, 0, 61, 0, 64, 0, 66, 69]],
      [47, [57, 62, 66], [71, 0, 0, 69, 66, 0, 0, 0], [71, 0, 73, 74, 69, 0, 66, 0]],
      [43, [55, 59, 62], [64, 0, 0, 0, 62, 0, 0, 0], [64, 0, 66, 64, 62, 0, 0, 64]],
    ],
  },
  mystery: {
    bpm: 84, voices: ["chime", "soft", "warm"], rhythm: "flow",
    bars: [
      [42, [57, 61, 64], [0, 73, 0, 0, 76, 0, 0, 0], [0, 73, 0, 76, 78, 0, 76, 73]],
      [43, [55, 59, 62], [0, 74, 0, 0, 78, 0, 0, 74], [0, 74, 0, 78, 83, 0, 78, 74]],
      [45, [54, 57, 62], [0, 73, 0, 0, 69, 0, 0, 0], [0, 73, 0, 74, 76, 0, 73, 69]],
      [40, [54, 59, 64], [71, 0, 0, 66, 0, 0, 0, 0], [71, 0, 66, 0, 68, 0, 71, 0]],
    ],
  },
  tense: {
    bpm: 112, voices: ["reed", "pluck", "pulse"], rhythm: "pulse",
    bars: [
      [40, [55, 59, 64], [71, 0, 0, 72, 71, 0, 0, 0], [71, 71, 0, 72, 71, 0, 67, 71]],
      [40, [57, 60, 65], [69, 0, 0, 70, 69, 0, 65, 0], [69, 69, 0, 70, 69, 0, 65, 69]],
      [40, [55, 60, 64], [67, 0, 0, 69, 72, 0, 0, 0], [67, 67, 0, 69, 72, 0, 71, 69]],
      [47, [54, 57, 63], [71, 0, 0, 0, 66, 0, 63, 0], [71, 71, 0, 69, 66, 0, 63, 66]],
    ],
  },
  victory: {
    bpm: 108, voices: ["brass", "reed", "warm"], rhythm: "march",
    bars: [
      [46, [58, 62, 65], [65, 0, 0, 70, 74, 0, 0, 0], [65, 0, 65, 70, 74, 0, 72, 70]],
      [43, [58, 63, 67], [75, 0, 0, 74, 70, 0, 0, 0], [75, 0, 77, 75, 74, 0, 70, 0]],
      [43, [58, 62, 67], [67, 0, 0, 70, 74, 0, 77, 0], [67, 0, 67, 70, 74, 0, 77, 79]],
      [41, [57, 60, 65], [77, 0, 0, 75, 72, 0, 0, 0], [77, 0, 75, 74, 72, 0, 69, 0]],
    ],
  },
  sad: {
    bpm: 68, voices: ["reed", "chime", "warm"], rhythm: "flow",
    bars: [
      [45, [57, 60, 64], [76, 0, 0, 74, 72, 0, 0, 0], [76, 0, 77, 76, 74, 0, 72, 0]],
      [43, [55, 59, 64], [71, 0, 0, 0, 67, 0, 0, 0], [71, 0, 72, 71, 67, 0, 0, 69]],
      [41, [57, 60, 65], [69, 0, 0, 67, 65, 0, 0, 0], [69, 0, 72, 0, 69, 0, 67, 65]],
      [38, [57, 62, 65], [64, 0, 0, 0, 62, 0, 0, 0], [64, 0, 65, 64, 62, 0, 69, 72]],
    ],
  },
  dream: {
    bpm: 80, voices: ["soft", "chime", "warm"], rhythm: "flow",
    bars: [
      [45, [59, 61, 64], [76, 0, 0, 80, 0, 0, 83, 0], [76, 0, 78, 80, 0, 83, 80, 0]],
      [45, [59, 63, 66], [78, 0, 0, 75, 0, 0, 0, 0], [78, 0, 83, 0, 78, 0, 75, 0]],
      [49, [59, 64, 68], [76, 0, 0, 80, 0, 0, 85, 0], [76, 0, 78, 80, 0, 83, 85, 0]],
      [47, [59, 64, 66], [83, 0, 0, 0, 78, 0, 0, 0], [83, 0, 80, 0, 78, 0, 75, 0]],
    ],
  },
  energy: {
    bpm: 144, voices: ["brass", "pluck", "pulse"], rhythm: "pulse",
    bars: [
      [38, [57, 62, 65], [74, 0, 69, 72, 0, 74, 0, 0], [74, 74, 69, 72, 0, 74, 77, 76]],
      [46, [58, 62, 65], [70, 0, 65, 69, 0, 70, 0, 0], [70, 70, 65, 69, 0, 70, 72, 74]],
      [41, [57, 60, 65], [77, 0, 72, 76, 0, 77, 0, 0], [77, 77, 72, 76, 0, 77, 81, 79]],
      [48, [55, 60, 64], [76, 0, 74, 72, 0, 0, 67, 69], [76, 0, 74, 72, 0, 67, 69, 72]],
    ],
  },
} as const satisfies Record<string, Sketch>;

type Mood = keyof typeof sketches;
type LabelKey = (typeof feelings)[number][1];
const directions: Record<LabelKey, Mood> = {
  amusing: "joy", annoying: "tense", tense: "tense", beautiful: "dream",
  calm: "calm", dreamy: "dream", energy: "energy", desire: "dream",
  defiant: "energy", joy: "joy", sad: "sad", fear: "tense", victory: "victory",
  angry: "energy", awe: "victory", bittersweet: "sad", compassion: "calm",
  mystery: "mystery", entrancing: "dream", euphoria: "joy", exciting: "energy",
  chills: "mystery", disgust: "tense", pain: "sad", pride: "victory",
  romance: "dream", longing: "sad", mystical: "mystery",
};
export const moodOptions = Object.entries(sketches).map(([id, { bpm }]) => ({
  id, nameKey: "moodScore." + id, hintKey: "moodScore." + id + ".hint", bpm,
}));

/** A deliberate choice on the map takes precedence over the text suggestion. */
export function moodFor(scene: string, feeling?: string): Mood | undefined {
  const choice = feelings.find(([label]) => label === feeling);
  if (choice) return directions[choice[1]];
  const first = sceneFeelings(scene).wanted[0];
  const match = feelings.find(([label]) => label === first);
  return match && directions[match[1]];
}

type Hit = [start: number, midi: number, beats: number, velocity: number];

function arrange({ rhythm, bars, voices }: Sketch, variation: 0 | 1) {
  const melody: Hit[] = [], backing: Hit[] = [], bass: Hit[] = [];
  const gate = voices[0] === "chime" ? 0.67 : rhythm === "flow" ? 0.93 : 0.8;
  bars.forEach(([root, chord, sparse, busy], bar) => {
    const start = bar * 4;
    const line = variation ? busy : sparse;
    for (let i = 0; i < line.length; i++) {
      if (!line[i]) continue;
      let end = i + 1;
      while (end < line.length && !line[end]) end++;
      const accent = i === 0 ? 91 : i % 2 ? 72 : 83;
      melody.push([start + i / 2, line[i], (end - i) / 2 * gate, accent + (bar === 2 ? 5 : 0)]);
    }
    const [low, mid, high] = chord;
    if (rhythm === "flow") {
      const steps = variation ? [low, mid, high, mid, low, high] : [low, mid, high];
      const offsets = variation ? [0, 0.5, 1.5, 2, 2.5, 3] : [0, 1.5, 2.5];
      steps.forEach((pitch, i) => backing.push([start + offsets[i], pitch, variation ? 0.8 : 1.35, i % 2 ? 62 : 74]));
      bass.push([start, root, variation ? 2.2 : 3.7, 77]);
      if (variation) bass.push([start + 2.5, mid - 12, 1.25, 64]);
    } else if (rhythm === "pulse") {
      const steps = variation ? [low, high, mid, high, low, high, mid, high] : [low, high, mid, high];
      steps.forEach((pitch, i) => backing.push([start + i * (4 / steps.length), pitch, 0.44, i % 2 ? 61 : 78]));
      for (const beat of variation ? [0, 0.5, 1.5, 2, 3, 3.5] : [0, 1.5, 2, 3]) {
        bass.push([start + beat, beat === 3.5 ? root + 12 : root, 0.43, beat % 2 ? 75 : 92]);
      }
    } else {
      const skip = rhythm === "skip";
      const offsets = skip ? [1, 3] : [0, 2];
      const length = skip ? 0.48 : 1.36;
      for (const beat of offsets) {
        for (const pitch of chord) backing.push([start + beat, pitch, length, beat < 2 ? 67 : 61]);
        if (variation) backing.push([start + beat + (skip ? 0.5 : 1.5), high, 0.31, 54]);
      }
      bass.push([start, root, skip ? 0.84 : 1.5, 87], [start + 2, skip ? mid - 12 : root, 0.92, 78]);
      if (variation) bass.push([start + 3.5, root, 0.36, 65]);
    }
  });
  return [melody, backing, bass];
}

export function moodProject(id: string, variation: 0 | 1, profile?: ReferenceProfile): Project {
  if (!Object.hasOwn(sketches, id) || (variation !== 0 && variation !== 1)) throw Error("score.invalid");
  const sketch = sketches[id as Mood];
  const energy = profile ? contrast(profile.arousal) : 0;
  const brightness = profile ? contrast(profile.valence) : 0;
  const bpm = Math.round(sketch.bpm * (1 + 0.16 * energy));
  // Give higher-energy notes more separation. Keep the original pitches, beat
  // positions and accents so changing the reference preserves the chosen motif.
  const gate = 1 - energy * (energy > 0 ? 0.18 : 0.04);
  const duration = beatsToSeconds(16, bpm);
  const title = t("moodScore.title", t("moodScore." + id), variation ? "B" : "A");
  const leadGain = { chime: 0.36, soft: 0.225, reed: 0.25, brass: 0.25 };
  const gains = sketch.rhythm === "pulse" ? [0.30, 0.27, 0.35]
    : [leadGain[sketch.voices[0]], 0.22, 0.26];
  const inputs = arrange(sketch, variation).map((hits, part) => {
    const role = ["melody", "backing", "bass"][part];
    const name = t(part === 2 ? "moodScore.bass" : "studio." + role);
    const voice = sketch.voices[part];
    const patch = tones[voice];
    const { instrument } = noteTrackDefinition({
      ...BASIC_SYNTH,
      ...(part === 0 && {
        id: "mood-" + voice,
        algorithm: "expression-v1",
        program: { expression: leadTones[sketch.voices[0]](2 ** brightness), parameters: [] },
      }),
      name: t("moodScore." + voice),
      defaults: {
        ...BASIC_SYNTH.defaults, ...patch,
        cutoff: Math.round(patch.cutoff * 2 ** (1.8 * brightness)),
        drive: Math.max(0, patch.drive + brightness * (part === 2 ? 0.2 : 0.55)),
        attack: patch.attack * 2 ** (-0.65 * energy - 0.4 * brightness),
      },
    });
    // Stable local instance IDs make two previews of a sketch identical.
    instrument.id = voice;
    instrument.regions[0].id = voice;
    instrument.regions[0].releaseSeconds = patch.release;
    // Releases are in seconds. Leave room to speed up even the slow sketches
    // to 150 BPM without cutting off the last note at the loop boundary.
    const lastOff = 16 - patch.release * Math.max(150, bpm) / 60 - 0.01;
    const notes: NoteEvent[] = hits.map(([start, midi, length, velocity], i) => ({
      id: role + "-" + i, instrumentId: voice, articulation: "normal", start,
      duration: Math.min(length * gate, lastOff - start), midi,
      velocity: Math.round(velocity + energy * (start % 1 ? 5 : 13) + brightness * (1 - part) * 4),
    }));
    const score = { ...emptyScore(), bpm, instruments: [instrument], notes };
    return makeLayer({
      id: role, name, type: "instrument", duration, score,
      gain: gains[part], pan: [0.12, -0.25, 0][part],
      attack: 0, release: 0, decay: 0, cutoff: 22000,
    });
  });
  return {
    ...makeProject(title), bpm, duration, inputs,
    loopRegion: { start: 0, end: duration, crossfade: 0 },
  };
}
