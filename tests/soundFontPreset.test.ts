import { beforeAll, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { assembleSoundFont, validateSoundFontPreset, type SoundFontPreset } from '../src/soundFontPreset';
import { appendInstrumentNode } from '../src/instrumentNode';
import { emptyScore, requiredScoreAssets, renderScore, type Instrument } from '../src/instruments';
import { prepareProjectSamples } from '../src/prepareSamples';
import { packProject, unpackProject } from '../src/resourcePackage';
import { definitionProject } from '../src/soundDefinitions';
import { makeProject, encodeSamples } from '../src/model';
import { bindInstrumentNote } from '../src/instrumentMapping';
import { prepareSoundFontEngine } from '../src/soundfont/runtime';

// A two-sample SF2. Only sample 0 is reached by the test phrase. Both pieces
// of the bank must remain present across asset renaming and project packing.
function fixture() {
  const chunk=(name:string,data:Buffer)=>{
    const header=Buffer.alloc(8);header.write(name);header.writeUInt32LE(data.length,4);
    return Buffer.concat([header,data,Buffer.alloc(data.length%2)]);
  };
  const list=(name:string,parts:Buffer[])=>chunk('LIST',Buffer.concat([Buffer.from(name),...parts]));
  const tables:Buffer[]=[];
  function rows(id:string,width:number,count:number,fill?:(data:Buffer)=>void){
    const data=Buffer.alloc(width*count);fill?.(data);tables.push(chunk(id,data));
  }
  rows('phdr',38,2,b=>{b.write('Tone');b.write('EOP',38);b.writeUInt16LE(1,38+24);});
  rows('pbag',4,2,b=>b.writeUInt16LE(1,4));
  rows('pmod',10,1);rows('pgen',4,2,b=>b.writeUInt16LE(41));
  rows('inst',22,2,b=>{b.write('Tone');b.write('EOI',22);b.writeUInt16LE(1,42);});
  rows('ibag',4,2,b=>b.writeUInt16LE(2,4));
  rows('imod',10,1);rows('igen',4,3,b=>{b.writeUInt16LE(54);b.writeUInt16LE(1,2);b.writeUInt16LE(53,4);});
  const source=new Int16Array(128+46);
  for(let i=0;i<128;i++)source[i]=Math.round(10000*Math.sin(2*Math.PI*i/64));
  const sound=Float32Array.from(source,x=>x/32768);
  rows('shdr',46,3,b=>{
    for(let i=0;i<2;i++){
      const pos=i*46,base=i*source.length;
      b.write('tone'+i,pos);b.writeUInt32LE(base,pos+20);b.writeUInt32LE(base+128,pos+24);
      b.writeUInt32LE(base+16,pos+28);b.writeUInt32LE(base+80,pos+32);
      b.writeUInt32LE(22050,pos+36);b[pos+40]=60;b.writeUInt16LE(1,pos+44);
    }
    b.write('EOS',92);
  });
  const info=list('INFO',[chunk('ifil',Buffer.from([2,0,1,0])),chunk('isng',Buffer.from('EMU8000\0')),chunk('INAM',Buffer.from('Test bank\0'))]);
  const samples=Buffer.from(source.buffer);
  const sdta=list('sdta',[chunk('smpl',Buffer.concat([samples,samples]))]);
  const suffix=list('pdta',tables);
  const bank=chunk('RIFF',Buffer.concat([Buffer.from('sfbk'),info,sdta,suffix]));
  const preset:SoundFontPreset={schema:'momo.soundfont/v1',bank:0,program:0,prefix:bank.subarray(0,bank.length-suffix.length-samples.length*2).toString('base64'),suffix:suffix.toString('base64'),sampleAssets:['a','b']};
  const asset=(id:string)=>({id,name:id,sampleRate:22050,channels:[encodeSamples(sound)]});
  const assets={a:asset('a'),b:asset('b')};
  const instrument:Instrument={id:'voice',name:'Tone',soundFont:preset,keyRange:{low:60,high:61},regions:[{
    id:'mapped',assetId:'a',soundFont:true,rootMidi:60,keyLow:60,keyHigh:61,velocityLow:1,velocityHigh:127,articulation:'normal',roundRobin:0,tuneCents:0,gainDb:0,releaseSeconds:.1
  }]};
  return {bank,preset,sound,assets,instrument};
}

beforeAll(async()=>prepareSoundFontEngine(async()=>Uint8Array.from(await readFile(new URL('../src/soundfont/fluidsynth-2.6.3.wasm',import.meta.url))).buffer));

it('uses independent expressive voices for SoundFont notes, with an unchanged chord mate',()=>{
  const {instrument,assets}=fixture();
  const n={id:"a",midi:60,start:0,duration:1,articulation:"normal",instrumentId:instrument.id,velocity:80};
  const base={...emptyScore(), instruments:[instrument]};
  const added={...n,id:"b",midi:61};
  const altered={...n,expression:{slide:-200,bend:100,swell:0.3}};
  const play=(notes: typeof n[])=>renderScore({...base,notes},assets,1,44100,0).left;
  const plain=play([n]), expressed=play([altered]), harmony=play([added]);
  const mixed=play([added,altered]);
  expect(expressed.some((v,i)=>Math.abs(v-plain[i])>.001)).toBe(true);
  expect(mixed.every((v,i)=>Math.abs(v-expressed[i]-harmony[i])<1e-6)).toBe(true);
});

it('rebuilds the original PCM16 and rejects wrong sizes, missing dependencies and fractional PCM',()=>{
  const {preset,sound,assets,bank}=fixture();
  validateSoundFontPreset(preset,assets);
  expect(Buffer.from(assembleSoundFont(preset,()=>sound))).toEqual(bank);
  expect(()=>validateSoundFontPreset({...preset,bank:1},assets)).toThrow();
  for(const level of [NaN,Infinity,-61,49]) expect(()=>validateSoundFontPreset({...preset,presentationGainDb:level},assets)).toThrow();
  expect(()=>validateSoundFontPreset({...preset,sampleAssets:['a']},assets)).toThrow();
  expect(()=>validateSoundFontPreset(preset,{a:assets.a})).toThrow();
  expect(()=>assembleSoundFont(preset,()=>Float32Array.from(sound,()=>.234567))).toThrow();
});

it('keeps the full preset when editing, adding to a project and reopening offline',async()=>{
  const {instrument,assets,sound}=fixture();
  const definition={schema:'momo.instrument/v1' as const,instrument,assets};
  const changed=bindInstrumentNote(definition,60,{type:'recording',assetId:'a',rootMidi:60});
  expect(changed.instrument.regions.find(r=>r.keyLow===60&&r.keyHigh===60)?.soundFont).toBeUndefined();
  expect(Object.keys(changed.assets)).toEqual(['a','b']);
  expect(requiredScoreAssets({...emptyScore(),instruments:[instrument]},assets,0).size).toBe(0);
  const project=appendInstrumentNode(makeProject('Test'),definitionProject(definition,true));
  const packed=await packProject(project);
  const output=async(p:typeof project)=>{
    const ready=await prepareProjectSamples(p),score=ready.inputs[0].player.score!;
    const full=score.instruments[0].soundFont!;
    expect(full.sampleAssets).not.toContain('a');
    expect([...requiredScoreAssets(score,ready.assets,0).values()]).toEqual([sound.length,sound.length]);
    const {left}=renderScore(score,ready.assets,1,44100,0);
    expect(left.some(n=>Math.abs(n)>.001)).toBe(true);
    return Buffer.from(left.buffer);
  };
  expect(await output(await unpackProject(packed))).toEqual(await output(project));
});

it('applies the portable audition gain after synthesis and preserves the default at zero dB',async()=>{
  const {instrument,assets}=fixture();
  const project=definitionProject({schema:'momo.instrument/v1',instrument,assets},true);
  const baseline=await prepareProjectSamples(project),score=baseline.inputs[0].player.score!;
  const quiet=renderScore(score,baseline.assets,1,44100,0).left;
  project.inputs[0].player.score!.instruments[0].soundFont!.presentationGainDb=6.020599913279624;
  const reopened=await prepareProjectSamples(await unpackProject(await packProject(project)));
  const loud=renderScore(reopened.inputs[0].player.score!,reopened.assets,1,44100,0).left;
  expect(loud).toEqual(Float32Array.from(quiet,value=>value*2));
});
