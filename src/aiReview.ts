import type { Project, RenderResult } from "./model";
import { nodeParent, isolatedNode, type NodeAddress } from "./nodeTree";
import { analyzeAudio } from "./audioAnalysis";
import { encodeWav } from "./engine";
import { audioResult } from "./exportAudio";

export function reviewAddress(raw: unknown): NodeAddress {
  const node = raw as NodeAddress;
  if (!node || typeof node.id !== "string" || !node.id || node.id.length > 120 ||
    !Array.isArray(node.path) || node.path.length > 6 ||
    node.path.some(id => typeof id !== "string" || !id || id.length > 120)) throw Error("ai.invalidEdit");
  return node;
}

// One layer, without embedded programs, MIDI events, sibling documents or sample data.
export function inspectNode(project: Project, raw: unknown) {
  const {path, id} = reviewAddress(raw);
  const parent = nodeParent(project, path);
  const layer = parent.inputs.find(x => x.id === id);
  if (!layer) throw Error("ai.missingNode");
  const {mix, score, synth, ...player} = layer.player;
  const bindings = parent.controls?.filter(c=>c.mappings.some(m=>m.layerId===id)).map(c=>({
    id:c.id, name:c.name, value:parent.controlValues?.[c.id] ?? c.defaultValue,
    mappings:c.mappings.filter(m=>m.layerId===id),
  }));
  return {
    path, ...layer, bindings,
    player: {
      ...player, synth: synth && {id:synth.id, name:synth.name, algorithm:synth.algorithm},
      children:mix?.inputs.map(x=>({id:x.id,name:x.name,type:x.player.type})),
      score:score && { bpm:score.bpm, noteCount:score.notes.length,
        instruments:score.instruments.map(x=>({id:x.id, name:x.name})) },
    },
  };
}

export async function handleAudioReview(op: string, args: {node?: unknown}, project: Project,
  render: (p: Project) => Promise<RenderResult>) {
  if (op === "inspect_node") return inspectNode(project, args.node);
  if (op !== "analyze") throw Error("ai.invalidEdit");
  const target = args.node === undefined ? project : isolatedNode(project, reviewAddress(args.node));
  return analyzeAudio(await render(target), target);
}

/** Return excerpts from the same bounded preview set shown by the editor. */
export function reviewTakes(renders: RenderResult[], options: {
  indexes?:number[]; start?:number; end?:number; matchLevels?:boolean;
}) {
  const {indexes = renders.map((_,i)=>i), start=0, end, matchLevels=false} = options;
  if (!Array.isArray(indexes) || !indexes.length || indexes.length>5 ||
      new Set(indexes).size!==indexes.length || indexes.some(i=>!Number.isInteger(i)||!renders[i]) ||
      typeof matchLevels!=="boolean") throw Error("ai.invalidEdit");
  let remaining = 8*1024*1024;
  const clips = indexes.map(index=>{
    const {sampleRate,left,right} = renders[index];
    const until = end===undefined ? left.length/sampleRate : end;
    const from = Math.floor(start*sampleRate), to = Math.min(left.length,Math.round(until*sampleRate));
    if (!Number.isFinite(start) || start<0 || !Number.isFinite(until) || until<=start ||
        until>left.length/sampleRate+1e-6 || from>=to) throw Error("ai.invalidRange");
    remaining -= (to-from)*4+44;
    if (remaining<0) throw Error("ai.previewBudget");
    return audioResult(left.subarray(from,to),right.subarray(from,to),sampleRate);
  });
  const target = Math.min(...clips.filter(c=>c.rms>1e-6).map(c=>c.rms));
  return clips.map((clip,i)=>{
    const gain = matchLevels && clip.rms>1e-6 ? target/clip.rms : 1;
    const scale = (samples:Float32Array)=>gain===1 ? samples : samples.map(x=>x*gain);
    const bytes = new Uint8Array(encodeWav({...clip,left:scale(clip.left),right:scale(clip.right)}));
    return {index:indexes[i], gain, start, seconds:clip.left.length/clip.sampleRate, bytes};
  });
}
