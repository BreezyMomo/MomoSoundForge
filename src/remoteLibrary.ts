import { openResourceGraph, GRAPH_BYTES } from './resourceGraph';
import { isInstrumentAudition, type InstrumentAudition } from './instrumentAudition';
import { audioReference, builtinPCM, cacheAudio, digest, registerAudioProvider, resolveAudio } from './sharedAudio';
import { validMethod, type GenerationMethod, type SoundResource, type ResourceKind } from './soundResources';
import type { SharedSampleReference, BuiltinSampleReference } from './sampleReference';

export const REMOTE_SCHEMA = 'momo.remote-sound-library/v1';
export const REMOTE_LIMITS = { sources: 32, index: 8 * 1024 * 1024, entries: 5000, audio: 4096, file: 48 * 1024 * 1024 };
export type RemoteFile = { file: string; sha256: string; bytes: number; decodedBytes: number };
export type RemoteAudio = RemoteFile & SharedSampleReference & { format: 'pcm' | 'wav16'; assetGains?: number[] };
export type SoundVariantGroup = { id: string; names: { zh: string; en: string }; order: number };
export type RemoteEntry = RemoteFile & { generation?:GenerationMethod; id: string; contentId: string; name: string; names?: Record<string,string>; kind: ResourceKind; category: string; description: string; preview: number[]; variantGroup?: SoundVariantGroup; audition?: InstrumentAudition };
export type RemoteIndex = { schema: typeof REMOTE_SCHEMA; libraryId: string; name: string; entries: RemoteEntry[]; audio: RemoteAudio[] };
export type RemoteLoadProgress = { phase: 'definition'|'audio'; completed: number; total: number; downloadedBytes: number };
export type RemoteLoadOptions = { signal?: AbortSignal; onProgress?: (progress: RemoteLoadProgress)=>void };
const validId = /^[a-zA-Z0-9-]{1,120}$/;
const fail = (key='invalid'): never => { throw Error('remote.'+key); };
const str = (v:unknown,n:number) => typeof v==='string' && v.length<=n;
const integer = (v:unknown,min:number,max:number) => Number.isSafeInteger(v) && Number(v)>=min && Number(v)<=max;
export function remoteIndexUrl(value:string) {
  let u:URL; try { u=new URL(value.trim()); } catch { return fail('url'); }
  if(u.protocol!=='https:' && !(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))fail('url');
  if(u.username||u.password||u.search||u.hash||u.href.length>2048)fail('url');
  if(u.pathname.endsWith('/'))u.pathname+='index.json';
  return u.href;
}
function file(raw:RemoteFile,base:string,max=REMOTE_LIMITS.file):RemoteFile {
  if(!raw||!str(raw.file,240)||! /^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+$/.test(raw.file)||raw.file.split('/').some(x=>x==='.'||x==='..')||
    !/^[a-f0-9]{64}$/.test(raw.sha256)||!integer(raw.bytes,1,max)||!integer(raw.decodedBytes,1,max))fail();
  const url=new URL(raw.file,base); if(url.origin!==new URL(base).origin)fail();
  return {file:raw.file,sha256:raw.sha256,bytes:raw.bytes,decodedBytes:raw.decodedBytes};
}
export function parseRemoteIndex(raw:unknown,url:string):RemoteIndex {
  const r=raw as RemoteIndex; remoteIndexUrl(url);
  if(!r||r.schema!==REMOTE_SCHEMA||typeof r.libraryId!=='string'||!validId.test(r.libraryId)||!str(r.name,120)||!r.name.trim()||!Array.isArray(r.entries)||r.entries.length>REMOTE_LIMITS.entries||!Array.isArray(r.audio)||r.audio.length>REMOTE_LIMITS.audio)fail();
  const ids=new Set<string>(), audioIds=new Set<string>();
  const entries=r.entries.map(e=>{
    const f=file(e,url,GRAPH_BYTES);
    if(typeof e.id!=='string'||!validId.test(e.id)||ids.has(e.id)||!/^(node|instrument|synth)-[a-f0-9]{64}$/.test(e.contentId)||!str(e.name,120)||!e.name.trim()||
      (e.generation!==undefined&&!validMethod(e.generation))||!['sound','recording','instrument','synth'].includes(e.kind)||!str(e.category,120)||!str(e.description,2000)||!Array.isArray(e.preview)||e.preview.length>160||e.preview.some(x=>!Number.isFinite(x)||Math.abs(x)>1))fail();
    if(e.names&&(!str(e.names.zh,120)||!str(e.names.en,120)))fail();ids.add(e.id);
    if (e.audition !== undefined && (e.kind !== 'instrument' || !isInstrumentAudition(e.audition))) fail();
    const group=e.variantGroup;
    if(group!==undefined&&(!group||e.kind==='instrument'||typeof group.id!=='string'||!validId.test(group.id)||
      !str(group.names?.zh,120)||!group.names.zh.trim()||!str(group.names?.en,120)||!group.names.en.trim()||
      !integer(group.order,1,REMOTE_LIMITS.entries)))fail();
    return {...f,generation:e.generation,id:e.id,contentId:e.contentId,name:e.name,names:e.names?{zh:e.names.zh,en:e.names.en}:undefined,kind:e.kind,category:e.category,description:e.description,preview:[...e.preview],
      ...(e.audition && {audition: {...e.audition}}),
      ...(group&&{variantGroup:{id:group.id,names:{zh:group.names.zh,en:group.names.en},order:group.order}})};
  });
  const audio=r.audio.map(a=>{
    const f=file(a,url);
    if(a.schema!=='momo.audio-reference/v1'||!/^audio-[a-f0-9]{64}$/.test(a.audioId)||audioIds.has(a.audioId)||!integer(a.frames,1,5760000)||!integer(a.sampleRate,8000,192000)||![1,2].includes(a.channelCount)||!['pcm','wav16'].includes(a.format))fail();
    if(a.format==='wav16'&&(a.sampleRate!==48000||a.channelCount!==2||!Array.isArray(a.assetGains)||a.assetGains.length>2||a.assetGains.some(x=>!Number.isFinite(x)||x<=0||x>1000)))fail();
    const expected=a.format==='pcm'?16+a.frames*a.channelCount*4:44+a.frames*4;
    if(a.decodedBytes!==expected)fail();audioIds.add(a.audioId);
    return {...f,schema:a.schema,audioId:a.audioId,frames:a.frames,sampleRate:a.sampleRate,channelCount:a.channelCount,format:a.format,assetGains:a.assetGains};
  });
  return {schema:REMOTE_SCHEMA,libraryId:r.libraryId,name:r.name,entries,audio};
}
class InterruptedDownload extends Error {}
function interrupted(error:unknown): never {
  if (error instanceof Error && error.message.startsWith('remote.')) throw error;
  throw new InterruptedDownload('remote.network', {cause:error});
}
function waitForRetry(delay:number, signal:AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise(resolve => {
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    }
    const timer = setTimeout(finish, delay);
    signal.addEventListener('abort', finish, {once:true});
  });
}
async function bounded(stream:ReadableStream<Uint8Array>,limit:number,onBytes?:(bytes:number)=>void,signal?:AbortSignal,onReadError?:(error:unknown)=>never) {
  signal?.throwIfAborted();
  const reader=stream.getReader(),parts:Uint8Array[]=[];let size=0;
  const abort=()=>{void reader.cancel().catch(()=>{});};signal?.addEventListener('abort',abort,{once:true});
  try { for(;;){const {done,value}=await reader.read().catch(onReadError);signal?.throwIfAborted();if(done)break;if((size+=value.length)>limit)fail('budget');onBytes?.(value.length);parts.push(value);} }
  finally{signal?.removeEventListener('abort',abort);await reader.cancel().catch(()=>{});reader.releaseLock();}
  const result=new Uint8Array(size);let offset=0;for(const p of parts){result.set(p,offset);offset+=p.length;}return result;
}
export async function fetchRemoteBytes(url:string,limit:number,fetcher:typeof fetch=fetch,options:RemoteLoadOptions={},onBytes?:(bytes:number)=>void) {
  const timeout = AbortSignal.timeout(60000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  let reported = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await waitForRetry(200 * attempt, signal);
    options.signal?.throwIfAborted();
    if (timeout.aborted) return fail('network');
    try {
      const response = await fetcher(url, {credentials:'omit', redirect:'error', signal}).catch(interrupted);
      if (!response.ok || !response.body) {
        void response.body?.cancel().catch(() => {});
        if ([408, 502, 503, 504].includes(response.status)) throw new InterruptedDownload('remote.network');
        return fail('network');
      }
      let received = 0;
      return await bounded(response.body, limit, bytes => {
        received += bytes;
        if (received > reported) {
          onBytes?.(received - reported);
          reported = received;
        }
      }, signal, interrupted);
    } catch (error) {
      options.signal?.throwIfAborted();
      if (timeout.aborted) return fail('network');
      if (!(error instanceof InterruptedDownload)) throw error;
    }
  }
  return fail('network');
}
export async function fetchRemoteIndex(url:string,fetcher:typeof fetch=fetch) {
  const address=remoteIndexUrl(url),bytes=await fetchRemoteBytes(address,REMOTE_LIMITS.index,fetcher);
  try{return parseRemoteIndex(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),address);}catch(e){if(e instanceof Error&&e.message.startsWith('remote.'))throw e;return fail();}
}
export function createRemoteLoader(index:RemoteIndex,url:string,fetcher:typeof fetch=fetch) {
  const audio=new Map(index.audio.map(a=>[a.audioId,a]));
  const decoded=async(f:RemoteFile,options:RemoteLoadOptions={},onBytes?:(bytes:number)=>void)=>{
    const bytes=await fetchRemoteBytes(new URL(f.file,url).href,f.bytes,fetcher,options,onBytes);
    if(bytes.length!==f.bytes||await digest(bytes)!==f.sha256)fail('verify');
    const result=await bounded(new Response(bytes).body!.pipeThrough(new DecompressionStream('gzip')),f.decodedBytes,undefined,options.signal);
    if(result.length!==f.decodedBytes)fail('verify');return result;
  };
  return async(entry:RemoteEntry,complete=true,options:RemoteLoadOptions={}):Promise<SoundResource>=>{
    const progress:RemoteLoadProgress={phase:'definition',completed:0,total:0,downloadedBytes:0};
    const report=()=>{options.signal?.throwIfAborted();options.onProgress?.({...progress});};
    const received=(bytes:number)=>{progress.downloadedBytes+=bytes;report();};
    report();
    const graph=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await decoded(entry,options,received)));
    if(graph.root!==entry.contentId||graph.entry?.id!==entry.id||graph.entry?.kind!==entry.kind)fail('verify');
    const opened=await openResourceGraph(graph),providers=new Map<string,()=>Promise<Uint8Array>>();
    // Validate the whole dependency closure before registering any source.
    for(const [id,ref]of opened.audio){const a=audio.get(id);if(!a||a.frames!==ref.frames||a.sampleRate!==ref.sampleRate||a.channelCount!==ref.channelCount)fail('missing');
      providers.set(id,async()=>{const raw=await decoded(a!,complete?options:{},complete?received:undefined),pcm=a!.format==='pcm'?raw:builtinPCM(raw,a as unknown as BuiltinSampleReference);
        if((await audioReference(pcm)).audioId!==id)fail('verify');return pcm;});}
    if(complete){
      progress.phase='audio';progress.total=providers.size;report();
      for(const [id,provider]of providers){
        options.signal?.throwIfAborted();
        const ref=opened.audio.get(id)!,bytes=await resolveAudio(ref,provider,{signal:options.signal,preferFallback:true});
        options.signal?.throwIfAborted();await cacheAudio(id,bytes);
        progress.completed++;report();
      }
    }
    options.signal?.throwIfAborted();
    // Captured URLs remain valid for this open resource even if its subscription is removed.
    if(!complete)for(const [id,provider]of providers)registerAudioProvider(id,provider);
    return {...opened.resource,name:entry.name,category:entry.category,description:entry.description,preview:entry.preview,
      ...(entry.audition && {audition: {...entry.audition}})};
  };
}
