import { compileAuthoredSynth } from "./authoredSynth";
import type { AuthoredProgram } from "./program";
import type { SynthParameter } from "../synthesizers";

export type ScControl = Omit<SynthParameter, "default">;
const hostControls = new Set(["out", "freq", "gate", "life", "momoPreviousFreq"]);
export const isScUserParameter = (key:string) => !hostControls.has(key) && key !== "momoGain" && key !== "momoSeed";
export const SC_NUMBER_LIMIT = 1e7;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= SC_NUMBER_LIMIT;

/** The declaration owns the default. Optional author settings describe its control in SoundForge. */
export function authoredParameters(program: AuthoredProgram): SynthParameter[] {
  const {defaults} = compileAuthoredSynth(program.source);
  return Object.entries(defaults).filter(([key]) => isScUserParameter(key) || program.controls?.some(p => p.variable === key && p.bind === "duration")).map(([variable, value]) => {
    const settings = program.controls?.find(p => p.variable === variable);
    const extent = Math.min(SC_NUMBER_LIMIT, Math.max(1, 10 ** Math.ceil(Math.log10(Math.abs(value) || 1))));
    const min = value < 0 ? -extent : 0;
    return {variable, name:"", min, max:extent, step:extent/100, ...settings, default:value};
  });
}

export function parseScControls(raw: unknown, source: string): ScControl[] | undefined {
  if (raw === undefined) return;
  const {defaults} = compileAuthoredSynth(source);
  if (!Array.isArray(raw) || raw.length > 24) throw Error("resources.scControlInvalid");
  const keys = new Set<string>();
  const bindings = new Set<string>();
  const limits = {duration:[0.1,30], cutoff:[30,22000], endFrequency:[20,20000]};
  return raw.map(p => {
    if (!p || typeof p.variable !== "string" || !Object.hasOwn(defaults, p.variable) || (!isScUserParameter(p.variable) && !(p.variable === "life" && p.bind === "duration")) || keys.has(p.variable) ||
        typeof p.name !== "string" || p.name.length > 120 ||
        !finite(p.min) || !finite(p.max) || !finite(p.step) || p.min >= p.max || p.step <= 0 ||
        p.step > p.max-p.min || defaults[p.variable] < p.min || defaults[p.variable] > p.max)
      throw Error("resources.scControlInvalid");
    if (p.bind !== undefined) {
      const range = typeof p.bind === "string" && Object.hasOwn(limits,p.bind) && limits[p.bind as keyof typeof limits];
      if (!range || bindings.has(p.bind) || p.min < range[0] || p.max > range[1] ||
          (p.bind === "duration" && p.variable !== "life")) throw Error("resources.scControlInvalid");
      bindings.add(p.bind);
    }
    if (p.scale !== undefined && (p.scale !== "log" || p.min <= 0)) throw Error("resources.scControlInvalid");
    if (p.ends !== undefined && !["zh","en"].every(lang => Array.isArray(p.ends?.[lang]) &&
        p.ends[lang].length === 2 && p.ends[lang].every((v:unknown)=>typeof v === "string" && v.length<=120)))
      throw Error("resources.scControlInvalid");
    keys.add(p.variable);
    return {variable:p.variable, name:p.name.trim(), min:p.min, max:p.max, step:p.step,
      ...(p.bind && {bind:p.bind}), ...(p.scale && {scale:p.scale}), ...(p.ends && {ends:{zh:p.ends.zh,en:p.ends.en}})};
  });
}

// Keep the author's ranges across source edits, including moving a default beyond its old range.
export function withScSource(program: AuthoredProgram, source: string): AuthoredProgram {
  const {defaults} = compileAuthoredSynth(source);
  const controls = program.controls?.filter(p => Object.hasOwn(defaults,p.variable)).map(p =>
    ({...p, min:Math.min(p.min,defaults[p.variable]), max:Math.max(p.max,defaults[p.variable])}));
  return controls?.length ? {...program, source, controls} : {engine:program.engine, voice:program.voice, source};
}

export function withScDefaults(source: string, values: Record<string,number>): string {
  const {literals,defaults} = compileAuthoredSynth(source);
  const edits = Object.entries(values).filter(([key,value]) => literals.has(key) && value !== defaults[key])
    .map(([key,value]) => {
      if (!finite(value)) throw Error("resources.scControlInvalid");
      const span = literals.get(key)!;
      return {...span,text:(span.assigned ? "" : "=") + String(value)};
    }).sort((a,b) => b.start-a.start);
  for (const {start,end,text} of edits) source = source.slice(0,start) + text + source.slice(end);
  return source;
}

export function addScParameter(source: string, variable: string): string {
  const {defaults, hasArguments, insertAt} = compileAuthoredSynth(source);
  if (!/^[a-z][A-Za-z0-9_]{0,31}$/.test(variable) || !isScUserParameter(variable) || Object.hasOwn(defaults,variable))
    throw Error("resources.scControlVariable");
  const count = Object.keys(defaults).length;
  if (count >= 24) throw Error("resources.scControlLimit");
  const declaration = variable + "=0.5";
  const insert = hasArguments ? (count ? ", " : "") + declaration : " |" + declaration + "|";
  const next = source.slice(0,insertAt) + insert + source.slice(insertAt);
  compileAuthoredSynth(next);
  return next;
}
