import { describe, expect, it } from "vitest";
import { audioResult, makeLoop } from "../src/exportAudio";
import { makeLayer, makeProject } from "../src/model";
import { analyzeAudio, compareAudio, matchedPair } from "../src/audioAnalysis";
import { reviewTakes, inspectNode, handleAudioReview } from "../src/aiReview";
import { renderProject } from "../src/engine";

const tone = (frequency:number, amplitude:number) =>
  Float32Array.from({length:48000},(_,i)=>amplitude*Math.sin(2*Math.PI*i*frequency/48000));
const silent = new Float32Array(48000);
const mono = (freq:number, volume=0.25) => {
  const samples = tone(freq,volume);
  return audioResult(samples,samples,48000);
};
describe("render-based checks",()=>{
  it("distinguishes spectral differences from level changes and reads both channels",()=>{
    const a = analyzeAudio(audioResult(silent,tone(440,0.25),48000));
    const b = analyzeAudio(mono(440,0.5));
    expect(a.leadingHz[0]).toBeCloseTo(445,-1);
    expect(a.bandPower[1]).toBeGreaterThan(0.99);
    expect(compareAudio(a,b).spectralDistance).toBeCloseTo(0,4);
    expect(compareAudio(a,analyzeAudio(mono(5500))).spectralDistance).toBeGreaterThan(.99);
    expect(a.rmsDb).toBeCloseTo(-18.1,1);
    const quiet = analyzeAudio(audioResult(silent,silent,48000));
    expect(quiet.issues).toEqual(["silent"]);
    expect(quiet.leadingHz).toEqual([]);
    expect(quiet.attackMs).toBeNull();
    expect(quiet.bandPower.every(x=>x===0)).toBe(true);
  });
  it("locates the transient, release and over-limit signal without altering the buffer",()=>{
    const data = new Float32Array(48000);
    data.fill(0.15,480,3361); data[960]=0.95; data.fill(0.02,3361,4801);
    const r = {...audioResult(data,data,48000),sourcePeak:1.3,gainReduction:0.72,tailLimited:true};
    const check = analyzeAudio(r);
    expect(check).toMatchObject({onsetMs:10,attackMs:10,decayMs:50,tailMs:30,jumpMs:20});
    expect(check.issues).toEqual(expect.arrayContaining(["overload","jump","cut"]));
    expect(data[960]).toBeCloseTo(0.95);
  });
  it("checks the actual processed seam, including overlap",()=>{
    const r=mono(440);
    const p={...makeProject("Loop"),duration:1,loopRegion:{start:0,end:0.2495,crossfade:0}};
    expect(analyzeAudio(r,p).issues).toContain("seam");
    p.loopRegion.crossfade=0.03;
    const wave=makeLoop(r,p.loopRegion).left;
    expect(analyzeAudio(r,p).seamJump).toBeCloseTo(Math.abs(wave.at(-1)!-wave[0]));
    expect(analyzeAudio(r,p).issues).not.toContain("seam");
  });
  it("limits masking suggestions to audible, simultaneous clips",()=>{
    const p={...makeProject("mix"),duration:2,inputs:["a","b"].map(id=>makeLayer({
      id,frequency:440,endFrequency:440,duration:0.5,gain:0.2,
    }))};
    const conflicts = ()=>analyzeAudio(renderProject(p),p).masking;
    expect(conflicts()[0]).toMatchObject({ids:["a","b"],band:1});
    p.inputs[1].solo=true;
    expect(conflicts()).toEqual([]);
    p.inputs[1].solo=false;p.inputs[1].start=1;
    expect(conflicts()).toEqual([]);
    p.inputs[1].start=0;p.inputs[1].muted=true;
    expect(conflicts()).toEqual([]);
  });
  it("matches downward for A/B and bounded batch previews without changing the originals",()=>{
    const a=mono(600,0.6), b=mono(600,0.2);
    const old = a.left.slice();
    const [l,r] = matchedPair(a,b);
    expect(l.rms).toBeCloseTo(r.rms,6);
    const clips=reviewTakes([a,b],{start:0.25,end:0.5,indexes:[1,0],matchLevels:true});
    expect(clips.map(c=>c.index)).toEqual([1,0]);
    expect(clips[1].gain).toBeCloseTo(1/3);
    expect(clips[0].bytes.length).toBe(44+12000*4);
    expect(a.left.every((x,i)=>x===old[i])).toBe(true);
    expect(()=>reviewTakes([a,b],{indexes:[0,0]})).toThrow();
    expect(()=>reviewTakes([a,b],{end:1.2})).toThrow();
    expect(()=>reviewTakes([a,b],{indexes:[2]})).toThrow();
    const big = new Float32Array(2200000);
    expect(()=>reviewTakes([audioResult(big,big,48000)],{})).toThrow("ai.previewBudget");
  });
  it("describes only the requested node, with no PCM or source programs",async()=>{
    const project={...makeProject("demo"),inputs:[makeLayer({id:"a"}),makeLayer({id:"b",name:"other"})]};
    const node = {path:[],id:"a"};
    expect(inspectNode(project,node).id).toBe("a");
    expect(JSON.stringify(inspectNode(project,node))).not.toMatch(/other|channels|program/);
    expect(()=>inspectNode(project,{path:["missing"],id:"a"})).toThrow();
    expect(()=>inspectNode(project,{path:[],id:"nope"})).toThrow();
    const result=await handleAudioReview("analyze",{node},project,async p=>renderProject(p));
    expect(result).toMatchObject({durationMs:500});
  });
});
