import { followSourceLength, patchLayer, projectDocument, SAMPLE_RATE } from "./model";
import { isNativeEffect } from "./createTrack";
import { effectTail, MAX_EFFECT_TAIL } from "./nodeEffects";
import { audioResult, contentRange } from "./exportAudio";
import { t } from "./i18n";
import type { Player, Project, RenderResult } from "./model";
import type { RecordingDefinition } from "./recordingDefinition";
import { resourceProject, type SoundResource } from "./soundResources";
import { compileAuthoredSynth } from "./supercollider/authoredSynth";
import { withScDefaults } from "./supercollider/parameters";
import { synthParameters, type SynthDefinition, type SynthParameter } from "./synthesizers";

export type TrialValues = Record<string, number>;
type NativeEffectSettings = Pick<Player, "impact" | "foley" | "water" | "rodSwing">;
export type LibraryTrial = { kind: "parameters"; values: TrialValues } | { kind: "native"; settings: NativeEffectSettings };
// Audition settings live in the current tab until explicitly applied to a new layer.
export const libraryTrials = new Map<string, LibraryTrial>();

export function nativeEffectContext(resource: SoundResource) {
  if (resource.kind !== "sound") return;
  const project = resourceProject(resource);
  const [layer] = project.inputs;
  if (project.inputs.length === 1 && isNativeEffect(layer.player.type) && project.master === 1 &&
      !project.echo && !project.effects && !project.controls?.length && layer.start === 0 &&
      Math.abs(project.duration - layer.duration) < 1e-6) return { project, layer };
}

export function nativeEffectSettings({ impact, foley, water, rodSwing }: Player): NativeEffectSettings {
  if (impact) return { impact };
  if (foley) return { foley };
  if (water) return { water };
  return { rodSwing };
}

export function applyLibraryTrial(resource: SoundResource, trial: LibraryTrial | undefined): SoundResource {
  if (!trial) return resource;
  if (trial.kind === "parameters") return applyTrial(resource, trial.values);
  const context = nativeEffectContext(resource);
  if (!context) return resource;
  const { project, layer } = context;
  const after = patchLayer(layer, { player: trial.settings });
  return { ...resource, payload: projectDocument({
    ...project, duration: followSourceLength(project, layer, after), inputs: [after],
  }) };
}

export function trialParameters(resource: SoundResource): SynthParameter[] {
  if (resource.kind === "recording") {
    const r = resource.payload as RecordingDefinition;
    return [
      { variable: "gainDb", name: t("score.gainDb"), min: -60, max: 24, step: 0.1, default: r.gainDb },
      { variable: "tuneCents", name: t("score.tuneCents"), min: -1200, max: 1200, step: 1, default: r.tuneCents },
    ];
  }
  if (resource.kind === "sound") {
    const p = resourceProject(resource);
    const controls = (p.controls ?? []).filter(c => !c.hidden).map(c => ({
      variable:"control:" + c.id, name:c.name, min:c.min, max:c.max, step:(c.max-c.min)/100,
      default:p.controlValues?.[c.id] ?? c.defaultValue,
    }));
    return [...controls, {variable:"master", name:t("editor.master"), min:0, max:1.5, step:0.01, default:p.master}];
  }
  if (resource.kind !== "synth") return [];
  const synth = resource.payload as SynthDefinition;
  const program = synth.scProgram;
  if (program?.voice === "authored-v1") {
    const parameters = synthParameters(synth);
    const {life} = compileAuthoredSynth(program.source).defaults;
    if (life !== undefined && !parameters.some(p => p.variable === "life")) {
      parameters.push({variable:"life", name:t("inspector.generatorDuration"), min:0.1, max:30, step:0.01,
        default:Math.max(0.1, Math.min(30, life)), bind:"duration"});
    }
    return parameters;
  }
  if (synth.program?.parameters.length) return synth.program.parameters;
  return [{variable:"frequency", name:t("prop.frequency"), min:20, max:20000, step:1, default:synth.defaults.frequency}];
}

export function applyTrial(resource: SoundResource, values: TrialValues): SoundResource {
  if (!Object.keys(values).length) return resource;
  if (resource.kind === "recording") return {...resource, payload:{...resource.payload as RecordingDefinition, ...values}};
  if (resource.kind === "sound") {
    const p = resourceProject(resource);
    for (const c of p.controls ?? []) {
      const v = values["control:" + c.id];
      if (v !== undefined) p.controlValues = {...p.controlValues, [c.id]:v};
    }
    return {...resource, payload:projectDocument({...p, master:values.master ?? p.master})};
  }
  if (resource.kind !== "synth") return resource;
  const synth = resource.payload as SynthDefinition;
  let payload: SynthDefinition;
  if (synth.scProgram?.voice === "authored-v1") {
    payload = {...synth, scProgram:{...synth.scProgram, source:withScDefaults(synth.scProgram.source, values)}};
  } else if (synth.program?.parameters.length) {
    payload = {...synth, program:{...synth.program, parameters:synth.program.parameters.map(p =>
      ({...p, default:values[p.variable] ?? p.default}))}};
  } else {
    payload = {...synth, defaults:{...synth.defaults, ...values}};
  }
  return {...resource, payload};
}

export function waveformThumbnail({left, right}: Pick<RenderResult, 'left' | 'right'>) {
  const columns = Math.min(108, left.length);
  return Array.from({length: columns}, (_, column) => {
    const start = Math.floor(column * left.length / columns);
    const end = Math.floor((column + 1) * left.length / columns);
    let peak = 0;
    for (let sample = start; sample < end; sample++) {
      const leftSample = left[sample], rightSample = right[sample];
      if (Math.abs(leftSample) > Math.abs(peak)) peak = leftSample;
      if (Math.abs(rightSample) > Math.abs(peak)) peak = rightSample;
    }
    return Math.round(peak * 10000) / 10000 || 0;
  });
}

export async function renderLibrarySound(project: Project, render: (project: Project) => Promise<RenderResult>) {
  const body = Math.max(0.01, contentRange(project, {}).contentEnd);
  // The master renderer fades its last frame. Give it a silent frame beyond the source.
  const frame = 1 / SAMPLE_RATE;
  let audio = await render({...project, duration:body + frame});
  const layers = contentRange({...project, effects:undefined, echo:0}, audio);
  // Feedback may remain audible below the work-range estimate. Render the engine's
  // full effect budget, then locate the last representable sample in the actual PCM.
  const masterTail = (project.echo > 0 ? MAX_EFFECT_TAIL : 0)
    + (effectTail(project.effects) > 0 ? MAX_EFFECT_TAIL : 0);
  const endTime = layers.tailEnd + masterTail;
  if (endTime > body) audio = await render({...project, duration:endTime + frame});
  // Keep the attack, internal pauses and every sample representable in the stereo PCM16 download.
  const audible = (v:number) => Math.round(v * (v < 0 ? 32768 : 32767)) !== 0;
  let end = audio.left.length;
  while (end && !audible(audio.left[end - 1]) && !audible(audio.right[end - 1])) end--;
  if (!end) end = Math.min(audio.left.length, Math.max(1, Math.round(body * audio.sampleRate)));
  return audioResult(audio.left.subarray(0,end), audio.right.subarray(0,end), audio.sampleRate);
}

export function libraryAudioCache() {
  let last: {key:string; result:Promise<RenderResult>} | undefined;
  return (key:string, resource:SoundResource, render:(project:Project)=>Promise<RenderResult>) => {
    // Two catalogues can demonstrate the same immutable instrument with different notes.
    const cacheKey = JSON.stringify([key, resource.audition]);
    if (last?.key === cacheKey) return last.result;
    const result = renderLibrarySound(resourceProject(resource,true),render);
    last = {key:cacheKey,result};
    result.catch(() => { if (last?.result === result) last = undefined; });
    return result;
  };
}
