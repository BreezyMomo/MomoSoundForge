import { isGameEffect, type ScProgram } from "./program";
import { compileAuthoredSynth } from "./authoredSynth";
import { isScUserParameter } from "./parameters";
import { mixScEvents, MAX_AUTHORED_DEFS, SC_BLOCK, type ScEvent } from "./runtime";
import { osc } from "./osc";

export type ScNote = {
  program: ScProgram;
  part: string;
  frequency: number;
  strength: number;
  gain: number;
  seed: number;
  start: number;
  held: number;
  release: number;
  oneShot: boolean;
  sweepRatio?: number;
  effectLength?: number;
  cutoff?: number;
  synthValues?: Record<string,number>;
};
const quantize = (seconds: number, rate: number) =>
  Math.round((seconds * rate) / SC_BLOCK) * SC_BLOCK;

// A voice receives a whole performance. Consecutive finger changes on a sustained
// flute can share one breath; independent and overlapping notes keep their own nodes.
export function mixScNotes(
  notes: ScNote[],
  rate: number,
  left: Float32Array,
  right: Float32Array,
) {
  const events: ScEvent[] = [];
  const sources = new Map<string,string>();
  const lastFlute = new Map<
    string,
    { end: number; release: ScEvent; node: number; pitch: number }
  >();
  let nextId = 1000;
  for (const note of notes) {
    const voice = note.program.voice;
    const start = quantize(note.start, rate);
    if (start >= left.length) continue;
    if (note.program.voice==="authored-v1") {
      const {source}=note.program;
      if (!sources.has(source)) {
        if (sources.size>=MAX_AUTHORED_DEFS) throw Error("error.renderBudget");
        sources.set(source,"momoUser"+sources.size);
      }
      const {defaults}=compileAuthoredSynth(source);
      const id=nextId++, life=note.effectLength??(note.oneShot?note.release:note.held+note.release);
      const args:(number|string)[]=["freq",note.frequency,"gate",1,"life",life,
        "momoGain",note.gain*note.strength,"momoSeed",note.seed];
      for (const [key,value] of Object.entries(note.synthValues ?? {})) {
        if (isScUserParameter(key) && Object.hasOwn(defaults,key))
          args.push(key,value);
      }
      events.push({frame:start,message:osc("/s_new",sources.get(source)!,id,0,0,...args)});
      if (!note.oneShot && Object.hasOwn(defaults,"gate"))
        events.push({frame:start+Math.max(SC_BLOCK,quantize(note.held,rate)),message:osc("/n_set",id,"gate",0)});
      events.push({frame:start+Math.max(SC_BLOCK,quantize(life,rate)),message:osc("/n_free",id)});
      continue;
    }
    if (isGameEffect(voice)) {
      const life = note.effectLength ?? (note.oneShot ? note.release : note.held + note.release);
      const color = Math.max(0, Math.min(1, Math.log((note.cutoff ?? 4800) / 1200) / Math.log(8)));
      events.push({ frame: start, message: osc("/s_new", voice, nextId++, 0, 0,
        "freq", note.frequency, "endFreq", note.frequency * (note.sweepRatio ?? 1),
        "life", Math.max(0.01, life), "amp", note.gain * note.strength, "seed", note.seed, "color", color) });
      continue;
    }
    const held = note.oneShot
      ? Math.max(0.005, note.release * 0.75)
      : note.held;
    const end = Math.max(start + SC_BLOCK, quantize(note.start + held, rate));
    const drum = voice === "steelTongue";
    const amplitude = note.gain * (drum ? 0.92 : 0.62 * note.strength ** 0.8);
    const controls: (string | number)[] = [
      "freq",
      note.frequency,
      "amp",
      amplitude,
    ];
    const knobs=note.synthValues??{};
    if (drum) {
      const position=knobs.strikePosition??0.5;
      controls.push(
        "strength",
        Math.min(1,note.strength * (0.65 + position * 0.7)),
        "touch",
        Math.max(0,Math.min(1,note.seed / 65536 + position - 0.5)),
        "damp",1 - (knobs.ringAmount??0.92),
        "life",
        note.oneShot ? note.release : note.held + note.release,
        "release",
        note.release,
      );
    } else {
      // Tonguing shapes the initial breath burst. The membrane contribution colors the held note.
      const breath=knobs.breathAmount??0.5;
      controls.push(
        "tongue", Math.min(1,0.12+0.96*breath),
        "membrane", 0.96-0.66*breath,
        "pressure",Math.min(1,(0.12+0.88*note.strength)*(0.48+1.04*(knobs.blowPressure??0.5))),
        "release",
        note.oneShot ? Math.max(0.005, note.release - held) : note.release,
      );
    }
    if (note.sweepRatio)
      controls.push("sweepRatio", note.sweepRatio, "sweepTime", note.held);
    let node = nextId++;
    const previous = lastFlute.get(note.part);
    if (
      !drum &&
      !note.oneShot &&
      previous?.end === start &&
      previous.pitch !== note.frequency
    ) {
      node = previous.node;
      // Reuse the queued note-off as the pitch/pressure change at this exact block.
      previous.release.message = osc("/n_set", node, ...controls);
    } else {
      if (!drum) controls.push("seed", note.seed);
      events.push({
        frame: start,
        message: osc("/s_new", voice, node, 0, 0, ...controls),
      });
    }
    if (!drum || !note.oneShot) {
      const release = { frame: end, message: osc("/n_set", node, "gate", 0) };
      events.push(release);
      if (!drum && !note.oneShot)
        lastFlute.set(note.part, { end, release, node, pitch: note.frequency });
    }
  }
  mixScEvents(events, rate, left, right, sources);
}
