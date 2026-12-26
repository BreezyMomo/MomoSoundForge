import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import { generateVariants, strictExportSettings } from "../src/aiCapabilities";
import { applyEdits, projectScoreIssues } from "../src/aiAuthoring";
import { analyzeAudio, compareAudio } from "../src/audioAnalysis";
import { codecArguments, exportWav, renderExport, type ExportSettings } from "../src/exportAudio";
import type { Project, RenderResult } from "../src/model";

interface Encoder {
  FS: {writeFile(path:string, data:Uint8Array):void; readFile(path:string):Uint8Array; unlink(path:string):void};
  exec(...args:string[]):number;
  setTimeout(ms:number):void;
  reset():void;
}
let encoder: Promise<Encoder> | undefined;

async function loadEncoder(): Promise<Encoder> {
  const local = createRequire(import.meta.url);
  const binary = await readFile(new URL("./ffmpeg-core.wasm",import.meta.url));
  const factory = local("./ffmpeg-core.cjs");
  // The single-thread UMD wrapper expects a worker URL even with in-memory WASM.
  const original = Object.getOwnPropertyDescriptor(globalThis, "self");
  if (!original) Object.defineProperty(globalThis, "self", {value:{location:{href:import.meta.url}},configurable:true});
  try { return await factory({wasmBinary:binary, locateFile:(file:string)=>file}); }
  finally { if (!original) Reflect.deleteProperty(globalThis, "self"); }
}

export type Render = (project: Project) => Promise<RenderResult>;
export async function deliver(project: Project, settings: ExportSettings, render: Render) {
  if (settings.loopOnly && !project.loopRegion) throw Error("ai.loopRequired");
  const output = await renderExport(project, settings, render);
  const wav = new Uint8Array(exportWav(output,settings.mono));
  const info = {format:settings.format, duration:output.left.length / output.sampleRate,
    sampleRate:output.sampleRate, channels:settings.mono ? 1 : 2,
    peak:output.peak, rms:output.rms, gainReduction:output.gainReduction, listeningVerified:false};
  if (settings.format === "wav") return {bytes:wav, info};
  const core = await (encoder ??= loadEncoder());
  const filename = "result." + settings.format;
  core.FS.writeFile("input.wav",wav);
  try {
    core.setTimeout(60000);
    if (core.exec("-i","input.wav","-map_metadata","-1", ...codecArguments(settings.format),filename) !== 0)
      throw Error("error.encode");
    const bytes = Uint8Array.from(core.FS.readFile(filename));
    if (!bytes.length) throw Error("error.encode");
    return {bytes,info};
  } finally {
    core.FS.unlink("input.wav");
    try { core.FS.unlink(filename); } catch { /* Encoding failed before creating output. */ }
    core.reset();
  }
}

function fields(raw:unknown, allowed:string[]): asserts raw is Record<string,unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).some(k=>!allowed.includes(k)))
    throw Error("ai.invalidEdit");
}

export async function batchDelivery(base:Project, raw:unknown, render:Render, pack:(p:Project)=>Promise<Uint8Array>) {
  fields(raw, ["schema","variants","takes","settings","includeProject","bothRanges"]);
  const {schema,variants,takes,includeProject=true,bothRanges=false} = raw;
  if (schema !== "momo.soundforge.batch/v1" || (variants === undefined) === (takes === undefined) ||
      typeof includeProject !== "boolean" || typeof bothRanges !== "boolean") throw Error("ai.invalidEdit");
  const settings = strictExportSettings(raw.settings);
  let projects: Project[];
  if (variants !== undefined) {
    fields(variants,["count","amount","seed","preserve"]);
    projects = generateVariants(base,variants);
  } else {
    if (!Array.isArray(takes) || !takes.length || takes.length>5) throw Error("ai.invalidEdit");
    projects = takes.map(take=>{
      fields(take,["name","operations"]);
      if (typeof take.name !== "string" || !take.name.trim() || take.name.length>120 || !Array.isArray(take.operations))
        throw Error("ai.invalidEdit");
      return {...applyEdits(base,take.operations),name:take.name.trim()};
    });
  }
  if ((bothRanges || settings.loopOnly) && projects.some(p=>!p.loopRegion)) throw Error("ai.loopRequired");
  const archive = new JSZip(), entries = [];
  const prefix = (settings.prefix || base.name).replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0,80) || "sound";
  let size = 0;
  const add = (name:string,bytes:Uint8Array) => {
    size += bytes.byteLength;
    if (size > 128 * 1024 * 1024) throw Error("ai.exportBudget");
    archive.file(name,bytes);
  };
  // Only hold one native mix at a time. Each take is independent of the others.
  const original = analyzeAudio(await render(base),base);
  for (const [i,p] of projects.entries()) {
    const stem = prefix + "_" + String(i+1).padStart(2,"0");
    const native = await render(p), analysis = analyzeAudio(native,p);
    const files = [];
    for (const loopOnly of bothRanges ? [false,true] : [settings.loopOnly]) {
      const range = {...settings,loopOnly};
      const {bytes,info} = await deliver(p,range, q=>q===p ? Promise.resolve(native) : render(q));
      const file = stem + (bothRanges ? loopOnly ? "_loop" : "_full" : "") + "." + settings.format;
      add(file,bytes);
      files.push({file,loopOnly,...info});
    }
    const project = includeProject ? stem + ".soundforge" : undefined;
    if (project) add(project,await pack(p));
    entries.push({name:p.name,seed:p.seed,files,project,analysis,change:compareAudio(original,analysis),instrumentIssues:projectScoreIssues(p)});
  }
  const manifest = { schema:"momo.soundforge.delivery/v1", settings, original, entries };
  add("manifest.json",new TextEncoder().encode(JSON.stringify(manifest,null,2)));
  return {bytes: await archive.generateAsync({type:"uint8array",compression:"STORE"}),manifest};
}
