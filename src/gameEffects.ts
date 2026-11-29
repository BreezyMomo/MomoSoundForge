import { makeLayer, makeProject, type Project, type PlayerInput } from "./model";
import { BASIC_SYNTH, type SynthDefinition } from "./synthesizers";
import { scProgram, type GameEffect } from "./supercollider/program";
import { resourceFromProject } from "./soundResources";
import type { SoundCategory } from "./libraryPreferences";

type EffectShape = {
  frequency: number; duration: number; field: "cutoff" | "endFrequency" | "generatorDuration";
  min: number; max: number; initial: number; category: SoundCategory;
};
export const gameEffects = {
  uiConfirm: { category: "interface", frequency: 530, duration: 0.14, field: "cutoff", min: 1200, max: 9600, initial: 4800 },
  uiFocus: { category: "interface", frequency: 810, duration: 0.10, field: "cutoff", min: 1200, max: 9600, initial: 3000 },
  uiBack: { category: "interface", frequency: 570, duration: 0.24, field: "generatorDuration", min: 0.15, max: 0.48, initial: 0.24 },
  uiReject: { category: "interface", frequency: 196, duration: 0.24, field: "cutoff", min: 1200, max: 9600, initial: 4200 },
  coinPickup: { category: "pickups", frequency: 1580, duration: 0.43, field: "generatorDuration", min: 0.12, max: 0.95, initial: 0.43 },
  energyAbsorb: { category: "pickups", frequency: 705, duration: 0.62, field: "generatorDuration", min: 0.22, max: 1.40, initial: 0.62 },
  arcadeJump: { category: "motion", frequency: 215, duration: 0.25, field: "endFrequency", min: 245, max: 1290, initial: 620 },
  airSwipe: { category: "impacts", frequency: 820, duration: 0.29, field: "generatorDuration", min: 0.1, max: 0.68, initial: 0.29 },
  energyBolt: { category: "impacts", frequency: 980, duration: 0.26, field: "cutoff", min: 1200, max: 9600, initial: 5100 },
  metalParry: { category: "impacts", frequency: 670, duration: 0.36, field: "generatorDuration", min: 0.14, max: 0.88, initial: 0.36 },
  portalOpen: { category: "magic", frequency: 142, duration: 1.12, field: "generatorDuration", min: 0.35, max: 2.5, initial: 1.12 },
} as const satisfies Record<GameEffect, EffectShape>;
export const effectChoices = Object.keys(gameEffects) as GameEffect[];

export function gameEffectResource(voice: GameEffect, name: string) {
  const {initial, category} = gameEffects[voice];
  const project = gameEffectProject(voice, initial, name);
  const id = "sfx-" + voice;
  // A preset has a stable content ID on repeated export. Insertion assigns a fresh layer ID.
  project.inputs[0].id = id;
  return { ...resourceFromProject(project, [], id), category };
}

export function gameEffectProject(voice: GameEffect, value: number, name: string): Project {
  const {field, frequency, min, max, duration} = gameEffects[voice];
  if (!Number.isFinite(value) || value < min || value > max) throw Error("definition.invalid");
  const length = field === "generatorDuration" ? value : duration;
  const defaults: SynthDefinition["defaults"] = { ...BASIC_SYNTH.defaults, frequency, endFrequency: frequency,
    attack: 0, release: 0, decay: 0, cutoff: 20000 };
  if (field !== "generatorDuration") defaults[field] = value;
  const synth: SynthDefinition = {schema: "momo.synth/v1", id: "sc." + voice, name,
    algorithm: "supercollider-v1", scProgram: scProgram(voice), defaults};
  const layer = makeLayer({ name, synth, ...defaults, duration: length, gain: 0.88 });
  return { ...makeProject(name), master: 1, duration: length, inputs: [layer] };
}

// A standalone cue follows changes to its natural length. Custom work windows keep their bounds.
export function followEffectLength(project: Project, before: PlayerInput, after: PlayerInput) {
  return project.inputs.length === 1 && !project.videoReference && !project.loopRegion &&
    Math.abs(before.start + before.duration - project.duration) < 1e-6
    ? Math.max(0.1, after.start + after.duration) : project.duration;
}
