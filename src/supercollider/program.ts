import definitions from "./definitions.json";
import type { Project } from "../model";
import { compileAuthoredSynth } from "./authoredSynth";
import { parseScControls, type ScControl } from "./parameters";

export type ScVoice = keyof typeof definitions;
export const scVoices = Object.keys(definitions) as ScVoice[];
export type GameEffect = Exclude<ScVoice, "steelTongue" | "bambooDizi">;
export function isGameEffect(voice: ScProgram["voice"] | undefined): voice is GameEffect {
  return voice !== undefined && voice !== "authored-v1" && voice !== "steelTongue" && voice !== "bambooDizi";
}
export const SC_ENGINE = "supersonic-scsynth/0.99.0";
type BuiltinProgram = {
  engine: typeof SC_ENGINE;
  voice: ScVoice;
  synthDef: string;
};
export type AuthoredProgram = {engine:typeof SC_ENGINE; voice:"authored-v1"; source:string; controls?:ScControl[]};
export type ScProgram = BuiltinProgram | AuthoredProgram;

export function scProgram(voice: ScVoice): BuiltinProgram {
  return { engine: SC_ENGINE, voice, synthDef: definitions[voice] };
}

export function parseScProgram(raw: unknown): ScProgram {
  if (!raw || typeof raw !== "object") throw Error("definition.invalid");
  const value = raw as Record<string, unknown>;
  if (value.engine !== SC_ENGINE) throw Error("error.scVersion");
  if (value.voice === "authored-v1" && typeof value.source === "string") {
    compileAuthoredSynth(value.source);
    const controls = parseScControls(value.controls, value.source);
    return {engine:SC_ENGINE, voice:"authored-v1", source:value.source, ...(controls?.length ? {controls} : {})};
  }
  if (
    typeof value.voice !== "string" ||
    !scVoices.includes(value.voice as ScVoice) ||
    value.synthDef !== definitions[value.voice as ScVoice]
  )
    throw Error("definition.invalid");
  return scProgram(value.voice as ScVoice);
}

export function usesSuperCollider(project: Project): boolean {
  return project.inputs.some(
    ({ player }) =>
      player.synth?.algorithm === "supercollider-v1" ||
      player.score?.instruments.some((i) =>
        i.regions.some((r) => r.synth?.algorithm === "supercollider-v1"),
      ) ||
      (!!player.mix && usesSuperCollider(player.mix)),
  );
}
