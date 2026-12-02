import { beforeAll, describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { createStarterVoice, padNote } from "../src/phraseEditing";
import { definitionProject, bindDefinition } from "../src/soundDefinitions";
import { prepareScEngine } from "../src/supercollider/runtime";
import { mixScNotes, type ScNote } from "../src/supercollider/performance";
import {
  parseScProgram,
  scProgram,
  usesSuperCollider,
} from "../src/supercollider/program";
import { renderProject, encodeWav } from "../src/engine";
import { packProject, unpackProject } from "../src/resourcePackage";
import { selectRegion } from "../src/instruments";
import { bundledEntries } from "../src/bundledLibrary";
import { followSourceLength } from "../src/model";
import { withLayerValue, reusableInput } from "../src/model";
import { resourceProject } from "../src/soundResources";
import { sealResource } from "../src/resourceGraph";
import { authoredSynth, parseSynth, synthParameters, synthValues } from "../src/synthesizers";
import { addScParameter, withScDefaults, withScSource } from "../src/supercollider/parameters";
import { compileAuthoredSynth, ScSyntaxError, STARTER_SC_SOURCE } from "../src/supercollider/authoredSynth";
import { packResource, unpackResource } from "../src/resourcePackage";
import { resourceFromDefinition } from "../src/soundResources";
import { noteTrackDefinition, synthFromPlayer } from "../src/soundDefinitions";
import { editInstrumentCode, instrumentCodeProgram, setInstrumentTimbre, setPlayableKeys, sharedInstrumentVoice } from "../src/instrumentEditing";

const rate = 16000;
beforeAll(() =>
  prepareScEngine(
    async () =>
      Uint8Array.from(
        await readFile(
          "node_modules/supersonic-scsynth-core/wasm/clockwork-scsynth.wasm",
        ),
      ).buffer,
  ),
);
const classic = bundledEntries.filter(entry => entry.libraryKey);
describe("library-authored one-shot effects", () => {
  it("keeps a library preset's content identity across lookups and languages, and inserts independent layers", async () => {
    const entry = bundledEntries.find(e => e.names.en === "Coin Pickup")!;
    const [zh,en] = await Promise.all([entry.load(false),entry.load(true)]);
    const seal = (r: typeof zh) => sealResource(r, async () => { throw Error("unexpected sample"); });
    expect((await seal(zh)).root).toBe((await seal(en)).root);
    expect(zh.kind).toBe("synth");
    const preview = resourceProject(zh, true);
    const insert = resourceProject(zh);
    expect(preview.duration).toBe(0.43);
    expect(renderProject(preview, rate).left).toEqual(renderProject(insert, rate).left);
    expect(reusableInput(insert).input.id).not.toEqual(reusableInput(insert).input.id);
  });
  it.each(classic)("renders $id across the full control range and survives sharing", async entry => {
    const exportRate = 48000;
    const resource = await entry.load(false);
    const project = resourceProject(resource);
    const synth = project.inputs[0].player.synth!;
    const program = synth.scProgram;
    if (program?.voice !== "authored-v1") throw Error("missing source");
    const [{variable,bind,min,max}] = synthParameters(synth);
    const make = (value:number) => definitionProject({...synth,scProgram:{
      ...program,source:withScDefaults(program.source,{[variable]:value}),
    }});
    const reference = encodeWav(renderProject(project, exportRate));
    const variants = [min, max].map(value => renderProject(make(value), exportRate));
    for (const result of variants) {
      expect(result.rms).toBeGreaterThan(0.012);
      expect(result.sourcePeak).toBeLessThan(0.95);
      expect(Math.abs(result.left.at(-1)!)).toBeLessThan(0.025);
    }
    // Length controls move the acoustic event too, rather than simply appending silence.
    const features = variants.map(({left}) => {
      let power = 0, weighted = 0, motion = 0;
      for (let i = 1; i < left.length; i++) {
        const energy = left[i]**2;
        power += energy; weighted += i*energy; motion += (left[i]-left[i-1])**2;
      }
      return { time: weighted/power, brightness: motion/power };
    });
    if (bind === "duration") expect(features[1].time).toBeGreaterThan(features[0].time*1.6);
    else expect(features[1].brightness).toBeGreaterThan(features[0].brightness*1.12);
    const reopened = await unpackProject(await packProject(project));
    expect(reopened.assets).toEqual({});
    expect(reopened.duration).toBe(project.duration);
    expect(usesSuperCollider(reopened)).toBe(true);
    expect(Buffer.from(encodeWav(renderProject(reopened, exportRate)))).toEqual(Buffer.from(reference));
  });
  it("follows the sole effect length without moving custom work bounds or producing invalid trimmed clips", async () => {
    const entry = classic.find(e => e.names.en === "Portal Opening")!;
    const project = resourceProject(await entry.load(false));
    const layer = project.inputs[0];
    const after = withLayerValue(layer, "generatorDuration", 2.5);
    expect(followSourceLength(project, layer, after)).toBe(2.5);
    expect(followSourceLength({...project, duration: 4}, layer, after)).toBe(4);
    const trimmed = withLayerValue({...layer, sourceStart: 0.9}, "generatorDuration", 0.35);
    expect(trimmed.sourceEnd).toBeGreaterThan(trimmed.sourceStart);
    expect(trimmed.duration).toBeGreaterThanOrEqual(0.01);
  });
});
describe("offline scsynth instrument contract", () => {
  it("supplies the preceding frequency only for nearby notes of the same part and voice", () => {
    const synth = authoredSynth(String.raw`SynthDef(\probe, { |out=0, freq=440, momoPreviousFreq=440| Out.ar(out, Pan2.ar(SinOsc.ar(momoPreviousFreq) * 0.2)); }).add;`, "Probe", "probe");
    expect(synthParameters(synth).some(p => p.variable === "momoPreviousFreq")).toBe(false);
    const note = (part:string,start:number,frequency:number):ScNote => ({
      program:synth.scProgram!, part, start, frequency, held:.08, release:.01, strength:1, gain:1, seed:17, oneShot:false,
    });
    const notes = [note("solo",0,220), note("solo",.12,440), note("other",.24,550), note("solo",.48,660)];
    const left = new Float32Array(rate), right = new Float32Array(rate);
    mixScNotes(notes, rate, left, right);
    const frequency = (start:number) => {
      const wave=left.subarray(Math.round((start+.01)*rate),Math.round((start+.07)*rate));
      const rises=wave.reduce((n,value,i) => n + Number(i>0 && wave[i-1]<0 && value>=0), 0);
      return rises/.06;
    };
    for(const [i,want] of [220,220,550,660].entries()) expect(Math.abs(frequency(notes[i].start)-want)).toBeLessThan(19);
  });
  it("authors a playable instrument from code, repairs a draft, and reopens the same tuned sound", async () => {
    const base=setPlayableKeys(noteTrackDefinition(authoredSynth(STARTER_SC_SOURCE,"Bell","bell")),[60,64,67]);
    const tuned=setInstrumentTimbre(base,"brightness",0.7);
    const before=instrumentCodeProgram(sharedInstrumentVoice(tuned))!;
    expect(compileAuthoredSynth(before.source).defaults.brightness).toBe(0.7);
    const incomplete=editInstrumentCode(tuned,{...before,source:"SynthDef("},before);
    expect(instrumentCodeProgram(sharedInstrumentVoice(incomplete))?.source).toBe("SynthDef(");
    expect(()=>resourceFromDefinition(incomplete)).toThrow();
    const source=String.raw`SynthDef(\hammer, { |out=0, freq=220, gate=1, hardness=0.3|
      Out.ar(out, Pan2.ar(SinOsc.ar(freq) * hardness * EnvGen.kr(Env.asr(0.002,1,0.12),gate,doneAction:2)));
    }).add;`
    const piano=editInstrumentCode(incomplete,{...before,source},before,"Piano");
    const program=instrumentCodeProgram(sharedInstrumentVoice(piano))!;
    const controls=[{variable:"hardness",name:"琴槌硬度",min:0,max:1,step:0.01}];
    const edited=editInstrumentCode(piano,{...program,controls,source:withScDefaults(source,{hardness:0.6})},program);
    const opened=await unpackResource(await packResource(resourceFromDefinition(edited)));
    const reopened=resourceProject(opened,true), score=reopened.inputs[0].player.score!;
    expect(opened.kind).toBe("instrument");
    expect(score.instruments[0].regions.map(r=>[r.keyLow,r.keyHigh,r.playback])).toEqual([[60,60,"gate"],[64,64,"gate"],[67,67,"gate"]]);
    const voice=score.instruments[0].regions[0];
    expect(voice.synth?.name).toBe("Piano");
    expect(synthParameters(voice.synth)[0]).toMatchObject({name:"琴槌硬度",default:0.6});
    const rendered=renderProject(reopened,rate);
    expect(rendered.left.some(n=>Math.abs(n)>0.04)).toBe(true);
    expect(Buffer.from(encodeWav(rendered)).equals(Buffer.from(encodeWav(renderProject(definitionProject(edited,true),rate))))).toBe(true);
    const otherKey=structuredClone(reopened);
    otherKey.inputs[0].player.score!.notes[0].midi=67;
    expect(Buffer.from(encodeWav(rendered)).equals(Buffer.from(encodeWav(renderProject(otherKey,rate))))).toBe(false);
  });
  it("tunes a shared instrument across sparse keys, preserves its source and keeps the tuned sound after sharing", async () => {
    const source=authoredSynth(STARTER_SC_SOURCE,"Bell","bell");
    if(source.scProgram?.voice!=="authored-v1") throw Error("expected authored bell");
    source.scProgram.controls=[{variable:"brightness",name:"金属感",min:0,max:1,step:0.01}];
    const original=setPlayableKeys(noteTrackDefinition(source),[60,62,64]);
    const tuned=setInstrumentTimbre(original,"brightness",0.82);
    expect(tuned.instrument.regions.map(r=>[r.id,r.keyLow,r.keyHigh])).toEqual(original.instrument.regions.map(r=>[r.id,r.keyLow,r.keyHigh]));
    expect(tuned.instrument.regions.map(r=>r.synthValues?.brightness)).toEqual([0.82,0.82,0.82]);
    expect(original.instrument.regions[0].synthValues?.brightness).toBe(0.24);
    expect(()=>setInstrumentTimbre(original,"brightness",2)).toThrow();
    const mixed=structuredClone(original);
    mixed.instrument.regions[1].synthValues!.brightness=1;
    expect(()=>setInstrumentTimbre(mixed,"brightness",0.5)).toThrow("instrument.separateTimbres");
    const resource=await unpackResource(await packResource(resourceFromDefinition(tuned)));
    const project=resourceProject(resource,true), score=project.inputs[0].player.score!;
    expect(synthParameters(score.instruments[0].regions[0].synth)[0].name).toBe("金属感");
    score.notes[0].midi=64;
    const originalProject=definitionProject(original,true);
    originalProject.inputs[0].player.score!.notes[0].midi=64;
    const wav=Buffer.from(encodeWav(renderProject(project,rate)));
    expect(wav.equals(Buffer.from(encodeWav(renderProject(originalProject,rate))))).toBe(false);
    expect(wav.equals(Buffer.from(encodeWav(renderProject(await unpackProject(await packProject(project)),rate))))).toBe(true);
  });
  it("edits declarations through the parameter panel without touching comments, locals or host arguments", () => {
    const src = String.raw`SynthDef(\voice, { arg out=0, tone /* initial */, gain = -1e-1;
      // tone=123
      Out.ar(out, SinOsc.ar(330) * tone * gain)
    })`;
    const updated = addScParameter(withScDefaults(src,{tone:0.81,gain:-0.42}),"shimmer");
    expect(updated).toContain("tone=0.81 /* initial */, gain = -0.42, shimmer=0.5;");
    expect(updated).toContain("// tone=123");
    expect(compileAuthoredSynth(updated).defaults).toEqual({out:0,tone:0.81,gain:-0.42,shimmer:0.5});
    for (const variable of ["gate","tone","momoSeed","1foo"]) expect(()=>addScParameter(src,variable)).toThrow();
    for (const args of ["", "||", "|freq=200|"])
      expect(compileAuthoredSynth(addScParameter(String.raw`SynthDef(\tone, { `+args+" Out.ar(0, SinOsc.ar(220)) })","spark")).defaults.spark).toBe(0.5);
  });
  it("retains ranges and independent layer values across render, resource packaging and project reopening", async () => {
    const synth = authoredSynth(STARTER_SC_SOURCE,"测试铃","parameter-bell");
    if (synth.scProgram?.voice !== "authored-v1") throw Error("missing authored definition");
    const settings = {variable:"brightness",name:"金属感",min:0.1,max:0.9,step:0.02};
    synth.scProgram.controls=[settings];
    expect(synthParameters(synth).map(p=>p.variable)).toEqual(["brightness","tail","amp"]);
    expect(synthParameters(synth)[0]).toEqual({...settings,default:0.24});
    for (const bad of [{min:0.3}, {step:0}, {variable:"freq"}, {variable:"missing"}])
      expect(()=>parseSynth({...synth,scProgram:{...synth.scProgram,controls:[{...settings,...bad}]}})).toThrow();
    expect(()=>synthValues(synth,{brightness:1})).toThrow();
    expect(()=>synthValues(synth,{gate:0})).toThrow();
    const wider = withScSource(synth.scProgram,withScDefaults(STARTER_SC_SOURCE,{brightness:1.2}));
    expect(wider.controls?.[0]).toMatchObject({max:1.2,name:"金属感"});
    const resource = await unpackResource(await packResource(resourceFromDefinition(synth)));
    const project = resourceProject(resource), layer = project.inputs[0];
    const before = renderProject(project,rate).left;
    layer.player.synthValues = {...layer.player.synthValues,brightness:0.82,tail:0.12};
    const actual = renderProject(project,rate).left;
    expect(actual).not.toEqual(before);
    const baked = synthFromPlayer(project,layer.id);
    expect(synthParameters(baked)[0]).toEqual({...settings,default:0.82});
    expect(renderProject(definitionProject(baked),rate).left).toEqual(actual);
    expect(renderProject(resourceProject(resource),rate).left).toEqual(before);
    const reopened = await unpackProject(await packProject(project));
    expect(reopened.inputs[0].player.synthValues).toEqual(layer.player.synthValues);
    expect(renderProject(reopened,rate).left).toEqual(actual);
    const instrument = noteTrackDefinition(synth), score = definitionProject(instrument,true);
    const region = score.inputs[0].player.score!.instruments[0].regions[0];
    const sounding = renderProject(score,rate).rms;
    region.synthValues = {...region.synthValues,amp:0};
    expect(sounding).toBeGreaterThan(0.01);
    expect(renderProject(await unpackProject(await packProject(score)),rate).rms).toBe(0);
  });
  it("loads all eleven original cues as independently editable source with their performance bindings", async () => {
    expect(classic).toHaveLength(11);
    for (const entry of classic) {
      const resource = await entry.load(false);
      const project = resourceProject(resource);
      const layer = project.inputs[0];
      const [knob] = synthParameters(layer.player.synth);
      expect(knob.ends?.zh).toHaveLength(2);
      expect(knob.ends?.en).toHaveLength(2);
      const field = knob.bind === "duration" ? "generatorDuration" : knob.bind!;
      const changed = withLayerValue(layer,field,knob.max);
      const edited = {...project,inputs:[changed],duration:changed.duration};
      const baked = synthFromPlayer(edited,changed.id);
      expect(synthParameters(baked)[0].default).toBe(knob.max);
      expect(Buffer.from(encodeWav(renderProject(edited,rate))).equals(
        Buffer.from(encodeWav(renderProject(definitionProject(baked),rate))))).toBe(true);
    }
  });
  it("renders authored code, reopens its editable source and uses the same sound after export", async () => {
    const synth=authoredSynth(STARTER_SC_SOURCE,"User bell","user-bell");
    const project=definitionProject(synth), reference=renderProject(project,rate);
    expect(reference.rms).toBeGreaterThan(0.01);
    const reopened=await unpackResource(await packResource(resourceFromDefinition(synth)));
    expect(reopened.payload).toMatchObject({scProgram:{source:STARTER_SC_SOURCE}});
    const restored=resourceProject(reopened);
    expect(restored.assets).toEqual({});
    const wav=Buffer.from(encodeWav(reference));
    expect(Buffer.from(encodeWav(renderProject(restored,rate))).equals(wav)).toBe(true);
    const changed=authoredSynth(STARTER_SC_SOURCE.replace("2.01","3.72"),"Other bell","other-bell");
    expect(Buffer.from(encodeWav(renderProject(definitionProject(changed),rate))).equals(wav)).toBe(false);
    expect(Buffer.from(encodeWav(renderProject(project,rate))).equals(wav)).toBe(true);
  });
  it("renders distinct authored graphs with identical SynthDef names together on one instrument track", async () => {
    const build=(osc:string,id:string)=>noteTrackDefinition(authoredSynth(STARTER_SC_SOURCE.replaceAll("SinOsc",osc),id,id));
    const sine=build("SinOsc","first"), triangle=build("LFTri","second");
    const p=definitionProject(sine,true), score=p.inputs[0].player.score!;
    score.instruments.push(triangle.instrument);
    const note=score.notes[0];
    score.notes.push({...note,id:"other-note",instrumentId:triangle.instrument.id});
    const render=(notes:typeof score.notes)=>{score.notes=notes;return renderProject(p,rate).left;};
    const both=[...score.notes], first=render([both[0]]), second=render([both[1]]);
    expect(first).not.toEqual(second);
    const mixed=render(both);
    let difference=0;
    for(let i=0;i<mixed.length;i++)difference=Math.max(difference,Math.abs(mixed[i]-first[i]-second[i]));
    expect(difference).toBeLessThan(0.0001);
    const reopened=await unpackProject(await packProject(p));
    expect(renderProject(reopened,rate).left).toEqual(mixed);
  });
  it("restarts noise deterministically and respects authored pitch, gate and duration", () => {
    const source=String.raw`(SynthDef(\hiss, { |out=0, freq=900, amp=0.3, gate=1, life=0.36|
      var env = EnvGen.kr(Env.asr(0.005,1,0.01), gate, doneAction: Done.freeSelf);
      Out.ar(out, Pan2.ar(LPF.ar(WhiteNoise.ar(amp),freq) * env));
    }).add;)`;
    const p=definitionProject(authoredSynth(source,"hiss","user-hiss"));
    expect(p.duration).toBe(0.36);
    expect(p.inputs[0].player.frequency).toBe(900);
    const a=renderProject(p,rate);
    expect(a.rms).toBeGreaterThan(0.005);
    expect(renderProject(p,rate).left).toEqual(a.left);
    const score=definitionProject(noteTrackDefinition(authoredSynth(source,"hiss","held-hiss")),true);
    expect(renderProject(score,rate).left.subarray(rate).every(x=>x===0)).toBe(true);
  });
  it("reports an unsupported line and rejects invalid output routes, done actions and excessive graphs", () => {
    try {compileAuthoredSynth(STARTER_SC_SOURCE.replace("SinOsc","UnknownTone"));throw Error("compiled");}
    catch(e){expect(e).toBeInstanceOf(ScSyntaxError);expect(e).toMatchObject({line:2,near:"UnknownTone"});}
    expect(()=>compileAuthoredSynth(STARTER_SC_SOURCE.replace("Out.ar(out","Out.ar(5"))).toThrow();
    expect(()=>compileAuthoredSynth(STARTER_SC_SOURCE.replace("doneAction: 2","doneAction: 13"))).toThrow();
    expect(()=>compileAuthoredSynth(STARTER_SC_SOURCE.repeat(120))).toThrow("resources.scBudget");
    expect(()=>compileAuthoredSynth(STARTER_SC_SOURCE.replace("SinOsc.ar(freq)",Array(70).fill("SinOsc.ar(freq)").join(" + ")))).toThrow("resources.scBudget");
  });
  it("rings on a strike, releases a held flute, and isolates alternating renders", () => {
    const drum = createStarterVoice("drum"),
      flute = createStarterVoice("flute");
    const project = definitionProject(drum),
      layer = project.inputs[0];
    const score = layer.player.score!;
    const note = padNote(drum.instrument, 64, 0);
    score.notes = [{ ...note, duration: 0.25 }];
    const hit = renderProject(project, rate);
    const peak = (a: Float32Array) =>
      a.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
    expect(peak(hit.left)).toBeGreaterThan(0.01);
    expect(peak(hit.left.subarray(rate / 2, rate))).toBeGreaterThan(0.001);
    score.notes[0].duration = 2;
    expect(Buffer.from(encodeWav(renderProject(project, rate)))).toEqual(
      Buffer.from(encodeWav(hit)),
    );
    const wind = bindDefinition(project, layer.id, flute, drum.instrument.id);
    const sustained = renderProject(wind, rate);
    expect(peak(sustained.left.subarray(rate / 2, rate))).toBeGreaterThan(0.01);
    wind.inputs[0].player.score!.notes[0].duration = 0.25;
    const released = renderProject(wind, rate);
    expect(peak(released.left.subarray(rate / 2))).toBeLessThan(0.00001);
    expect(Buffer.from(encodeWav(renderProject(project, rate)))).toEqual(
      Buffer.from(encodeWav(hit)),
    );
  });

  it("carries the compiled definition, alternate articulations and extended melody pitches through a portable project", async () => {
    const original = createStarterVoice("flute");
    const project = definitionProject(original),
      layer = project.inputs[0];
    const note = {
      ...padNote(original.instrument, 78, 0),
      articulation: "sustain",
    };
    layer.player.score!.notes = [note];
    const drum = createStarterVoice("drum", [note]);
    const next = bindDefinition(
      project,
      layer.id,
      drum,
      original.instrument.id,
    );
    const reopened = await unpackProject(await packProject(next));
    const score = reopened.inputs[0].player.score!;
    expect(score.notes[0]).toMatchObject({
      midi: 78,
      articulation: "sustain",
      start: 0,
      duration: 1,
    });
    const region = selectRegion(
      score.instruments[0],
      score.notes[0],
      0,
      new Map(),
    );
    expect(region?.synth?.scProgram).toEqual(scProgram("steelTongue"));
    expect(usesSuperCollider(reopened)).toBe(true);
    expect(renderProject(reopened, rate).peak).toBeGreaterThan(0.01);
    expect(Object.keys(reopened.assets)).toHaveLength(0);
  });

  it("rejects unrecognized engines and modified binary programs before starting a render", () => {
    const sc = scProgram("bambooDizi");
    expect(() =>
      parseScProgram({ ...sc, engine: "other" }),
    ).toThrow("error.scVersion");
    expect(() =>
      parseScProgram({ ...sc, synthDef: sc.synthDef.slice(8) }),
    ).toThrow("definition.invalid");
  });
});
