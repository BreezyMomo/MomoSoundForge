import definitions from "./definitions.json";
import type { Project } from "../model";

export type ScVoice = keyof typeof definitions;
export const SC_ENGINE = "supersonic-scsynth/0.99.0";
export type ScProgram = {
  engine: typeof SC_ENGINE;
  voice: ScVoice;
  synthDef: string;
};

export function scProgram(voice: ScVoice): ScProgram {
  return { engine: SC_ENGINE, voice, synthDef: definitions[voice] };
}

export function parseScProgram(raw: unknown): ScProgram {
  if (!raw || typeof raw !== "object") throw Error("definition.invalid");
  const value = raw as Record<string, unknown>;
  if (value.engine !== SC_ENGINE) throw Error("error.scVersion");
  if (
    typeof value.voice !== "string" ||
    (value.voice !== "steelTongue" && value.voice !== "bambooDizi") ||
    value.synthDef !== definitions[value.voice]
  )
    throw Error("definition.invalid");
  return scProgram(value.voice);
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
