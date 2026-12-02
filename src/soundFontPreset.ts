import type { SampleAsset } from './model';
import { sampleFrames } from './sampleReference';

/** The RIFF envelope and the authoring tables contain no sample data. Original
 * PCM16 frames are held in the normal project audio pool, in sampleAssets order. */
export type SoundFontPreset = {
  schema: 'momo.soundfont/v1';
  bank: number;
  program: number;
  prefix: string;
  suffix: string;
  sampleAssets: string[];
  keyMap?: Record<string,number>;
  /** Fixed preset audition level, applied after native MIDI synthesis. */
  presentationGainDb?: number;
};

const invalid = (): never => { throw Error('score.invalid'); };
const int = (n: unknown, max: number) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max;

function metadata(value: string) {
  if (typeof value !== 'string' || value.length > 256 * 1024 || !value.length || value.length % 4) invalid();
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0)); } catch { return invalid(); }
  return new DataView(bytes.buffer);
}
function tag(v: DataView, pos: number) {
  return String.fromCharCode(...new Uint8Array(v.buffer, pos, 4));
}

function headers(p: SoundFontPreset) {
  const prefix = metadata(p.prefix), suffix = metadata(p.suffix);
  if (prefix.byteLength < 48 || suffix.byteLength < 12 || tag(prefix,0) !== 'RIFF' || tag(prefix,8) !== 'sfbk'
    || tag(prefix,12) !== 'LIST' || tag(prefix,20) !== 'INFO') invalid();
  const infoSize=prefix.getUint32(16,true), sdta=20+infoSize+(infoSize%2);
  if (infoSize<4 || sdta+20!==prefix.byteLength || tag(prefix,sdta)!=='LIST' ||
      tag(prefix,sdta+8)!=='sdta' || tag(prefix,sdta+12)!=='smpl') invalid();
  const pcmBytes=prefix.getUint32(sdta+16,true);
  // Full preset playback must fit the editor's 24 MiB decoded PCM budget.
  if (!pcmBytes || pcmBytes%2 || pcmBytes>12*1024*1024 || prefix.getUint32(sdta+4,true)!==12+pcmBytes ||
      prefix.getUint32(4,true)!==prefix.byteLength+pcmBytes+suffix.byteLength-8) invalid();
  if(tag(suffix,0)!=='LIST' || suffix.getUint32(4,true)!==suffix.byteLength-8 || tag(suffix,8)!=='pdta') invalid();
  const tables: [string,number][]=[['phdr',38],['pbag',4],['pmod',10],['pgen',4],['inst',22],['ibag',4],['imod',10],['igen',4],['shdr',46]];
  let pos=12;
  for(const [name,width] of tables){
    if(pos+8>suffix.byteLength || tag(suffix,pos)!==name) invalid();
    const count=suffix.getUint32(pos+4,true);
    if(!count || count%width || pos+8+count>suffix.byteLength) invalid();
    if(name==='phdr' && (count!==2*width || suffix.getUint16(pos+28,true)!==p.program || suffix.getUint16(pos+30,true)!==p.bank)) invalid();
    if(name==='shdr'){
      const frames=pcmBytes/2;
      for(let s=pos+8;s<pos+8+count-width;s+=width){
        const start=suffix.getUint32(s+20,true),end=suffix.getUint32(s+24,true),rate=suffix.getUint32(s+36,true);
        if(start>=end || end>frames || !rate || rate>192000) invalid();
      }
    }
    pos+=8+count;
  }
  if(pos!==suffix.byteLength) invalid();
  return {prefix,suffix,pcmBytes};
}

export function validateSoundFontPreset(p: SoundFontPreset, assets: Record<string,SampleAsset>) {
  if(!p || typeof p!=='object' || Array.isArray(p) || Object.keys(p).some(k=>!['schema','bank','program','prefix','suffix','sampleAssets','keyMap','presentationGainDb'].includes(k))
    || p.schema!=='momo.soundfont/v1' || !int(p.bank,128) || !int(p.program,127) || !Array.isArray(p.sampleAssets)
    || !p.sampleAssets.length || p.sampleAssets.length>512) invalid();
  const gain=p.presentationGainDb;
  if(gain!==undefined && (typeof gain!=='number' || !Number.isFinite(gain) || gain < -60 || gain > 48)) invalid();
  if(p.keyMap!==undefined && (!p.keyMap || typeof p.keyMap!=='object' || Array.isArray(p.keyMap)
    || Object.keys(p.keyMap).length>128 || Object.entries(p.keyMap).some(([key,midi])=>!int(+key,127) || String(+key)!==key || !int(midi,127)))) invalid();
  const {pcmBytes}=headers(p);
  let frames=0;
  for(const id of p.sampleAssets){
    if(typeof id!=='string' || !Object.hasOwn(assets,id)) invalid();
    const a=assets[id];
    if(a.reference ? a.reference.schema!=='momo.audio-reference/v1' || a.reference.channelCount!==1 : a.channels.length!==1) invalid();
    frames+=sampleFrames(a);
  }
  if(frames*2!==pcmBytes) invalid();
}

/** Reconstitutes the exact SF2 accepted by FluidSynth; no interpolation, lossy
 * encoding, WAV headers or external dependency resolution occurs here. */
export function assembleSoundFont(preset: SoundFontPreset, monoChannel: (id: string)=>Float32Array) {
  const {prefix,suffix,pcmBytes}=headers(preset);
  const out=new Uint8Array(prefix.byteLength+pcmBytes+suffix.byteLength);
  out.set(new Uint8Array(prefix.buffer),0);
  const data=new DataView(out.buffer);
  let pos=prefix.byteLength;
  for(const id of preset.sampleAssets){
    const samples=monoChannel(id);
    if(pos+2*samples.length>prefix.byteLength+pcmBytes) invalid();
    for(const sample of samples){
      const value=sample*32768;
      if(!Number.isInteger(value) || value < -32768 || value > 32767) invalid();
      data.setInt16(pos,value,true);pos+=2;
    }
  }
  if(pos!==prefix.byteLength+pcmBytes) invalid();
  out.set(new Uint8Array(suffix.buffer),pos);
  return out;
}
