import { createRemoteLoader, fetchRemoteIndex, remoteIndexUrl, REMOTE_LIMITS, type RemoteIndex } from './remoteLibrary';
import { isFormerDefault, officialRecordingLibrary, relocatedSoundLibrary } from './officialSoundLibraries';

export type Subscription = { id:string; name:string; url:string; enabled:boolean; libraryId?:string; official?:boolean; autoName?:boolean };
export type RemoteState = Subscription & { index?:RemoteIndex; loading?:boolean; error?:string };
type Storage = Pick<globalThis.Storage,'getItem'|'setItem'>;
const KEY='momo-sound-forge:remote-libraries:v2';
export class RemoteLibraries {
  private states:RemoteState[];
  private listeners=new Set<()=>void>();
  private revisions=new Map<string,number>();
  constructor(defaults:Subscription[],private storage?:Storage,private fetcher:typeof fetch=fetch){
    this.states=defaults.map(s=>({...s,autoName:s.autoName===true}));
    try{
      const raw=storage?.getItem(KEY);
      if(!raw)return;
      const saved=JSON.parse(raw);
      if(!Array.isArray(saved)||saved.length>REMOTE_LIMITS.sources)throw Error();
      const ids=new Set();
      let moved=false;
      this.states=saved.map(s=>{
        if(typeof s.id!=='string'||ids.has(s.id)||typeof s.name!=='string'||!s.name.trim()||s.name.length>120||typeof s.enabled!=='boolean'||(s.libraryId!==undefined&&!/^[a-zA-Z0-9-]{1,120}$/.test(s.libraryId))||(s.autoName!==undefined&&typeof s.autoName!=='boolean'))throw Error();
        ids.add(s.id);
        const url=remoteIndexUrl(s.url);
        const relocation=relocatedSoundLibrary(url,s.libraryId,s.id);
        moved ||= Boolean(relocation);
        return {id:s.id,name:s.name,url,enabled:s.enabled,libraryId:s.libraryId,official:s.id==='official'||s.id===officialRecordingLibrary.id,autoName:s.autoName===true,...relocation};
      });
      this.states=this.states.filter(s=>!isFormerDefault(s.id,s.url,s.libraryId));
      if(moved||this.states.length!==saved.length){
        try{this.persist(this.states);}catch{/* Keep the updated list in memory when storage is read-only. */}
      }
    }catch{this.states=defaults;}
  }
  snapshot=()=>this.states;
  subscribe=(fn:()=>void)=>{this.listeners.add(fn);return()=>{this.listeners.delete(fn);};};
  private update(next:RemoteState[]){this.states=next;for(const f of this.listeners)f();}
  private persist(next:RemoteState[]){this.storage?.setItem(KEY,JSON.stringify(next.map(({id,name,url,enabled,libraryId,official,autoName})=>({id,name,url,enabled,libraryId,official,...(autoName?{autoName:true}:{})}))));this.update(next);}
  private stamp(id:string){const n=(this.revisions.get(id)??0)+1;this.revisions.set(id,n);return n;}
  private current(id:string,n:number){return this.revisions.get(id)===n&&this.states.some(s=>s.id===id);}
  installDefaultOnce(source:Subscription){
    // The receipt survives a deliberate removal from the subscription list.
    const receipt=KEY+':installed:'+source.id;
    try{if(this.storage?.getItem(receipt)==='1')return;}catch{/* Use the default for this session. */}
    const exists=this.states.some(s=>s.id===source.id||s.url===source.url||!!source.libraryId&&s.libraryId===source.libraryId);
    if(!exists){
      if(this.states.length>=REMOTE_LIMITS.sources)return;
      const next=[...this.states,source];
      try{this.persist(next);}catch{this.update(next);return;}
    }
    try{this.storage?.setItem(receipt,'1');}catch{/* Keep the configured list in memory. */}
  }
  async add(name:string,url:string){
    name=name.trim();url=remoteIndexUrl(url);
    if(!name||name.length>120||this.states.length>=REMOTE_LIMITS.sources)throw Error('remote.invalid');
    if(this.states.some(s=>s.url===url))throw Error('remote.duplicate');
    const index=await fetchRemoteIndex(url,this.fetcher);
    // Recheck after the asynchronous fetch: two dialogs may add concurrently.
    if(this.states.some(s=>s.url===url||s.libraryId===index.libraryId))throw Error('remote.duplicate');
    if(this.states.length>=REMOTE_LIMITS.sources)throw Error('remote.budget');
    this.persist([...this.states,{id:crypto.randomUUID(),name,url,enabled:true,libraryId:index.libraryId,index,autoName:false}]);
  }
  async edit(id:string,name:string,url:string){
    name=name.trim();url=remoteIndexUrl(url);const old=this.states.find(s=>s.id===id);if(!old)return;
    if(!name||name.length>120)throw Error('remote.invalid');
    if(this.states.some(s=>s.id!==id&&s.url===url))throw Error('remote.duplicate');
    const n=this.stamp(id);
    this.update(this.states.map(s=>s.id===id?{...s,loading:false}:s));
    const index=await fetchRemoteIndex(url,this.fetcher);
    if(!this.current(id,n))return;
    if(old.libraryId&&index.libraryId!==old.libraryId)throw Error('remote.identity');
    if(this.states.some(s=>s.id!==id&&s.libraryId===index.libraryId))throw Error('remote.duplicate');
    this.persist(this.states.map(s=>s.id===id?{...s,name,url,index,libraryId:index.libraryId,loading:false,error:undefined,autoName:false}:s));
  }
  remove(id:string){this.stamp(id);this.persist(this.states.filter(s=>s.id!==id));}
  enable(id:string,enabled:boolean){this.stamp(id);this.persist(this.states.map(s=>s.id===id?{...s,enabled,loading:false}:s));if(enabled)void this.refresh(id);}
  async refresh(id:string){
    const s=this.states.find(s=>s.id===id);if(!s||!s.enabled||s.loading)return;
    const n=this.stamp(id);this.update(this.states.map(x=>x.id===id?{...x,loading:true,error:undefined}:x));
    try{const index=await fetchRemoteIndex(s.url,this.fetcher);if(!this.current(id,n))return;
      if(s.libraryId&&s.libraryId!==index.libraryId)throw Error('remote.identity');
      if(this.states.some(x=>x.id!==id&&x.libraryId===index.libraryId))throw Error('remote.duplicate');
      this.persist(this.states.map(x=>x.id===id?{...x,index,libraryId:index.libraryId,name:x.autoName?index.name:x.name,loading:false,error:undefined}:x));
    }catch(e){if(this.current(id,n))this.update(this.states.map(x=>x.id===id?{...x,loading:false,error:e instanceof Error&&e.message.startsWith('remote.')?e.message:'remote.network'}:x));}
  }
  start(){for(const s of this.states)if(s.enabled&&!s.index&&!s.loading)void this.refresh(s.id);}
  loader(s:RemoteState){if(!s.index)throw Error('remote.invalid');return createRemoteLoader(s.index,s.url,this.fetcher);}
}
let browserStorage:Storage|undefined;try{browserStorage=globalThis.localStorage;}catch{/* browsing without persistent preferences */}
// A local authoring server can supply its complete review set in memory. Keep it
// isolated from installed subscriptions, including the default-install receipt.
declare const __MOMO_REVIEW_LIBRARIES__: Subscription[];
const review = import.meta.env?.DEV && typeof __MOMO_REVIEW_LIBRARIES__ !== 'undefined'
  ? __MOMO_REVIEW_LIBRARIES__ : undefined;
export const remoteLibraries = review
  ? new RemoteLibraries(review)
  : new RemoteLibraries([], browserStorage);
if (!review) remoteLibraries.installDefaultOnce(officialRecordingLibrary);
