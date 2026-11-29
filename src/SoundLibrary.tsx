import type { RemoteLoadOptions, RemoteLoadProgress } from './remoteLibrary';
import { packResource } from './resourcePackage';
import { importLibraryFile, RESOURCE_FILE_ACCEPT } from './resourceFileImport';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Button, Dialog, DialogContent, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@momo/workbench/react';
import { ChevronDown, Plus, Settings2 } from 'lucide-react';
import { createStarterVoice } from './phraseEditing';
import { authoredSynth, BASIC_SYNTH } from './synthesizers';
import { STARTER_SC_SOURCE } from './supercollider/authoredSynth';
import { t, language } from './i18n';
import { remoteLibraries } from './remoteSubscriptions';
import { RemoteLibrarySettings } from './RemoteLibrarySettings';
import { folderLibrary, libraryReady, onLibraryChange, type ResourceEntry, type LibraryIssue } from './folderLibrary';
import { type GenerationMethod, resourceFromDefinition, resourceFromProject, resourceProject, type SoundResource, type ResourceKind } from './soundResources';
import { resourceOrigin, type ResourceOrigin } from './resourceOrigin';
import { ResourceEditor, resourceError } from './ResourceEditor';
import { uid, type Project, type RenderResult, type SampleAsset } from './model';
import { noteTrackDefinition, parseDefinition, type SoundDefinition, type InstrumentDefinition } from './soundDefinitions';
import { PIANO_KEY_RANGE, setInstrumentRange } from './instrumentEditing';
import { download, safeFilename } from './storage';
import { Waveform } from './Waveform';
import { SOUND_CATEGORIES, rememberSound } from './libraryPreferences';
import { useResourcePreferences } from './useResourcePreferences';
import { pitchName } from './noteEditing';
import { noteCoverageIssue } from './noteCoverage';
import { type RecordingSummary } from './recordingSources';
import './resources.css';

type Props = {
  project: Project; ready: boolean; playback: string|null; saveHost?:HTMLElement|null;
  currentAssets?: Project['assets'];
  onInsert:(p:Project,kind?:ResourceKind)=>void;onOpen:(p:Project,origin?:ResourceOrigin)=>void;
  origin?:ResourceOrigin;onProjectSaved?:(p:Project,origin:ResourceOrigin)=>void;onPreview:(p:Project,key:string)=>void;onStop:()=>void;
  onRender:(p:Project)=>Promise<RenderResult>;onImportAudio:(file:File)=>Promise<SampleAsset>;
  selectionOnly?: boolean;
  newInstrumentTrack?: boolean;
  bindingType?: 'synth'|'instrument'; onBind?:(d:SoundDefinition)=>void; stale?:boolean;
  initialDefinition?:SoundDefinition;
  editInitial?:boolean;
  partNotes?: import('./instruments').NoteEvent[];
  onPreviewPhrase?: (definition: InstrumentDefinition, playbackKey: string) => void;
  sourceSelection?: { note:string; onSelect:(resource:SoundResource)=>Promise<void>|void };
};
function fresh(kind:'synth'|'instrument'):SoundResource {
  if(kind==='synth')return resourceFromDefinition({...structuredClone(BASIC_SYNTH),id:uid(),name:t('definition.untitledSynth')});
  const bell=authoredSynth(STARTER_SC_SOURCE,t('instrument.starterBell'),uid());
  const definition=noteTrackDefinition(bell);
  definition.instrument.name=t('definition.untitledInstrument');
  Object.assign(definition.instrument.regions[0],{playback:'one-shot',releaseSeconds:1});
  return resourceFromDefinition(setInstrumentRange(definition,PIANO_KEY_RANGE.low,PIANO_KEY_RANGE.high));
}
type LibraryKind='instrument'|'source'|'sound';
const cardAction=(kind:ResourceKind)=>kind==='instrument'?'phrase.playVoice':kind==='sound'?'phrase.insertClip':'phrase.addSource';
type Card = {generation?:GenerationMethod;key:string;relatedKeys?:string[];name:string;kind:ResourceKind;source:'local'|'remote';sourceLabel?:string;contentId?:string;category:string;description:string;preview:number[];load:(complete?:boolean,options?:RemoteLoadOptions)=>Promise<SoundResource>;entry?:ResourceEntry;recording?:RecordingSummary;variants?:Card[]};
const filterKeys=(card:Card)=>[card.key,...card.relatedKeys??[]];
const instrumentGroupName=(name:string) => name.split(' · ')[0].trim() || name;
const groupInstrumentCards=(cards:Card[]) => {
  const groups = new Map<string,Card>();
  for (const card of cards) {
    if (card.kind !== 'instrument') { groups.set(card.key, card); continue; }
    const groupName = instrumentGroupName(card.name);
    const groupKey = `${card.source}:${card.sourceLabel ?? ''}:${groupName}`;
    const current = groups.get(groupKey);
    if (!current) {
      groups.set(groupKey, {...card, key:`instrument-group-${groupKey}`, name:groupName, description:'', preview:[], variants:[card]});
    } else {
      current.variants!.push(card);
      current.relatedKeys = [...(current.relatedKeys ?? []), ...filterKeys(card)];
    }
  }
  return [...groups.values()].map(card => {
    if (!card.variants || card.variants.length <= 1) return card.variants?.[0] ?? card;
    const variantCount = card.variants.length;
    return {...card, description:t('resources.instrumentVariants',variantCount)};
  });
};
export function SoundLibrary(props:Props) {
  const [manage,setManage]=useState(false);
  useEffect(()=>{const open=()=>setManage(true);window.addEventListener('soundforge-open-resources',open);return()=>window.removeEventListener('soundforge-open-resources',open);},[]);
  return <><ResourceBrowser {...props} onManage={()=>setManage(true)}/>{manage&&<ResourceManager {...props} onClose={()=>setManage(false)}/>}</>;
}
export function ResourceManager({onClose,...props}:Props&{onClose:()=>void}) {
  return <Dialog open onOpenChange={open=>{if(!open)onClose();}}><DialogContent className="resource-dialog resource-manager" showCloseButton={false}>
    <header className="resource-header"><DialogTitle>{props.sourceSelection?t('instrument.chooseFor',props.sourceSelection.note):t(props.newInstrumentTrack?'add.notes':props.bindingType==='instrument'?'add.chooseVoice':props.bindingType==='synth'?'inspector.choose.synth':props.selectionOnly?'add.library':'resources.title')}</DialogTitle><Button variant="ghost" onClick={onClose}>{t('resources.close')}</Button></header>
    <ResourceBrowser {...props} onCloseEdit={props.editInitial?onClose:undefined} sourceSelection={props.sourceSelection?{...props.sourceSelection,onSelect:async r=>{await props.sourceSelection!.onSelect(r);onClose();}}:undefined} saveHost={null} expanded={!props.selectionOnly} onOpen={(p,origin)=>{props.onOpen(p,origin);onClose();}} onInsert={(p,kind)=>{props.onInsert(p,kind);onClose();}} onBind={props.onBind?d=>{props.onBind!(d);onClose();}:undefined}/>
  </DialogContent></Dialog>;
}
function ResourceBrowser(props:Props&{expanded?:boolean;onManage?:()=>void;onCloseEdit?:()=>void}) {
  const {project,ready,playback,onInsert,onOpen,onPreview,onStop,onImportAudio,onRender,bindingType,onBind,stale,sourceSelection}=props;
  const [entries,setEntries]=useState<ResourceEntry[]>([]),[query,setQuery]=useState(''),[kind,setKind]=useState<LibraryKind|''>(sourceSelection||bindingType==='synth'?'source':bindingType??''),[source,setSource]=useState('');
  const [method,setMethod]=useState('');
  const [libraryIssues,setLibraryIssues]=useState<LibraryIssue[]>([]),[libraryError,setLibraryError]=useState('');
  const [error,setError]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false);
  const [loadProgress,setLoadProgress]=useState<(RemoteLoadProgress&{name:string})|null>(null);
  const loadController=useRef<AbortController|null>(null);
  const [editor,setEditor]=useState<{resource:SoundResource;owned:boolean;base:Project;current?:boolean;newInstrument?:boolean}|null>(()=>props.editInitial && props.initialDefinition ? {resource:resourceFromDefinition(props.initialDefinition),owned:false,base:project,current:true} : null),[deleting,setDeleting]=useState<(ResourceEntry&{destination:number})|null>(null);
  const [noteSource,setNoteSource]=useState<{midi:number;label?:string;onSelect:(r:SoundResource)=>Promise<void>}|null>(null);
  const [preferences,setPreferences]=useResourcePreferences();
  const [showSettings,setShowSettings]=useState(false);
  const settingsId=useId();
  const [displayLimit,setDisplayLimit]=useState(48);
  const file=useRef<HTMLInputElement>(null),latest=useRef(project),alive=useRef(true);
  latest.current=project;
  const refresh=async()=>{try{await libraryReady;const report=await folderLibrary.inspect();if(alive.current){setEntries(report.entries);setLibraryIssues(report.issues);setLibraryError('');}}catch(e){if(alive.current){setEntries([]);setLibraryIssues([]);setLibraryError(resourceError(e));}}};
  useEffect(()=>{alive.current=true;void refresh();
    const off=onLibraryChange(()=>void refresh());return()=>{alive.current=false;loadController.current?.abort();off();};},[]);
  const run=async(fn:()=>Promise<void>|void)=>{if(busy)return;setBusy(true);setError('');setStatus('');try{await fn();}catch(e){if((e as DOMException).name!=='AbortError'&&alive.current)setError(resourceError(e));}finally{if(alive.current){setBusy(false);setLoadProgress(null);}}};
  const remember=(key:string)=>setPreferences(p=>({...p,recent:rememberSound(p.recent,key)}));
  const openEditor=(resource:SoundResource,owned=false,base=latest.current,current=false)=>setEditor({resource,owned,base,current});
  const newInstrument=()=>setEditor({resource:fresh('instrument'),owned:false,base:latest.current,newInstrument:true});
  const openScSource=(source:string,name:string)=>openEditor(resourceFromDefinition(authoredSynth(source,name,uid())));
  const useResource=async(r:SoundResource,base:Project=latest.current)=>{
    if(stale||base!==latest.current)throw Error('error.scopeChanged');
    onStop();if(sourceSelection){if(r.kind!=='recording'&&r.kind!=='synth')throw Error('instrument.invalidSource');await sourceSelection.onSelect(r);}
    else if(bindingType){if(r.kind!==bindingType||!onBind)throw Error('definition.typeMismatch');onBind(parseDefinition(r.payload));}
    else onInsert(resourceProject(r),r.kind);setEditor(null);
  };
  const subscriptions=useSyncExternalStore(remoteLibraries.subscribe,remoteLibraries.snapshot);
  useEffect(()=>{remoteLibraries.start();},[]);
  useEffect(()=>{if(source==='local'&&!folderLibrary.connected)setSource('');},[source,entries]);
  useEffect(()=>{if(source.startsWith('remote:')&&!subscriptions.some(s=>'remote:'+s.id===source))setSource('');},[source,subscriptions]);
  const remoteCards=new Map<string,Card>();
  for(const subscription of subscriptions){
    if(!subscription.enabled||!subscription.index||source.startsWith('remote:')&&source!==`remote:${subscription.id}`)continue;
    const loader=remoteLibraries.loader(subscription);
    for(const entry of subscription.index.entries){
      const existing=remoteCards.get(entry.contentId);
      if(existing){existing.sourceLabel+=' · '+subscription.name;continue;}
      const name=entry.names?.[language.interfaceLanguage().startsWith('zh')?'zh':'en']??entry.name;
      remoteCards.set(entry.contentId,{key:'remote-'+entry.contentId,generation:entry.generation,contentId:entry.contentId,name,kind:entry.kind,source:'remote',sourceLabel:subscription.name,category:entry.category,description:entry.description,preview:entry.preview,
        load:async(complete=true,options)=>({...await loader(entry,complete,options),name,id:entry.contentId})});
    }
  }
  const loadCard=async(c:Card,complete=true)=>{
    if(c.source!=='remote')return c.load(complete);
    const controller=new AbortController();loadController.current=controller;
    try{return await c.load(complete,{signal:controller.signal,onProgress:p=>{if(alive.current)setLoadProgress({...p,name:c.name});}});}
    finally{if(loadController.current===controller)loadController.current=null;if(alive.current)setLoadProgress(null);}
  };
  const previewPhrase = bindingType === 'instrument' ? props.onPreviewPhrase : undefined;
  function previewButton(key: string, load: (complete: boolean) => Promise<SoundResource> | SoundResource) {
    const playbackKey = previewPhrase ? 'phrase-preview-' + key : key;
    const active = playback === playbackKey;
    return <Button variant="outline" disabled={busy || !ready || (!!previewPhrase && stale)} aria-pressed={active}
      onClick={() => void run(async () => {
        if (active) { onStop(); return; }
        const resource = await load(!!previewPhrase);
        if (!alive.current) return;
        if (previewPhrase) {
          const candidate = parseDefinition(resource.payload);
          if (candidate.schema !== 'momo.instrument/v1') throw Error('definition.typeMismatch');
          previewPhrase(candidate, playbackKey);
          const missing = props.partNotes?.filter(n => noteCoverageIssue(candidate.instrument, n)).length;
          if (missing) setStatus(t('grid.uncovered', missing));
        } else onPreview(resourceProject(resource, true), playbackKey);
      })}>{t(active ? 'resources.stop' : previewPhrase ? 'grid.previewPhrase' : 'resources.listen')}</Button>;
  }
  const cardPreview = (card: Card) => previewButton(card.key, complete => {
    remember(card.key);
    return loadCard(card, complete);
  });
  const locals=entries.map<Card>(entry=>({key:'local-'+entry.id,generation:entry.generation,name:entry.name,kind:entry.kind,source:'local',sourceLabel:folderLibrary.name,category:entry.category,description:entry.description,preview:entry.preview,entry,load:()=>folderLibrary.load(entry.id)}));
  const cards=[...remoteCards.values(),...locals];
  const libraryIsEmpty=entries.length===0&&!subscriptions.some(s=>s.enabled&&s.index?.entries.length);
  const libraryStatusVisible=subscriptions.some(s=>s.enabled&&(s.loading||s.error));
  const [category,setCategory]=useState('');
  useEffect(()=>setDisplayLimit(48),[query,kind,method,source,category,preferences.filter]);
  const matches=(c:Card)=>(!sourceSelection||c.kind==='recording'||c.kind==='synth')&&(!bindingType||c.kind===bindingType)&&(!method||(c.kind==='synth'||c.kind==='recording'?c.kind:c.generation??'unknown')===method)&&(!source||c.source===source||source.startsWith('remote:')&&c.source==='remote')&&(!category||c.category===category)&&
    `${c.name} ${c.description} ${c.category} ${SOUND_CATEGORIES.includes(c.category as never)?t('library.'+c.category):''}`.toLowerCase().includes(query.trim().toLowerCase())&&
    (preferences.filter==='all'||filterKeys(c).some(key=>(preferences.filter==='favorites'?preferences.favorites:preferences.recent).includes(key)));
  const matchingInstruments=!sourceSelection&&!bindingType&&query.trim()&&kind!==''&&kind!=='instrument'?cards.filter(c=>c.kind==='instrument'&&matches(c)).length:0;
  const visibleRaw=cards.filter(c=>matches(c)&&(!kind||c.kind===kind||kind==='source'&&(c.kind==='recording'||c.kind==='synth')));
  const visible=groupInstrumentCards(visibleRaw)
    .sort((a,b)=>preferences.filter==='recent'?Math.min(...filterKeys(a).map(k=>preferences.recent.indexOf(k)).filter(i=>i>=0))-Math.min(...filterKeys(b).map(k=>preferences.recent.indexOf(k)).filter(i=>i>=0)):0);
  const recordingCount=visible.filter(c=>c.kind==='recording').length;
  const fileImport=async(f:File)=>{
    const base=latest.current;
    const resource=await importLibraryFile(f,onImportAudio);
    if(!alive.current)return;
    if(base!==latest.current)throw Error('error.scopeChanged');
    if(sourceSelection&&resource.kind!=='recording'&&resource.kind!=='synth')throw Error('instrument.invalidSource');
    if(bindingType&&resource.kind!==bindingType)throw Error('definition.typeMismatch');
    openEditor(resource,false,base);
  };
  const current=()=>void run(async()=>{const snapshot=latest.current,audio=await onRender(snapshot);const preview=Array.from({length:160},(_,i)=>{let peak=0;for(let n=Math.floor(i*audio.left.length/160);n<Math.floor((i+1)*audio.left.length/160);n++)if(Math.abs(audio.left[n])>Math.abs(peak))peak=audio.left[n];return Math.max(-1,Math.min(1,peak));});const origin=props.origin?.destination===folderLibrary.destination&&folderLibrary.connected?props.origin:undefined;const resource=resourceFromProject(snapshot,preview);openEditor(origin?{...resource,id:origin.id,version:origin.version,category:origin.category,description:origin.description}:resource,!!origin,snapshot,true);});
  return <div className={'resource-browser '+(props.expanded?'resource-browser-expanded':'')}>
    {props.saveHost&&createPortal(<Button variant="outline" disabled={!ready||busy} onClick={current}>{t('resources.current')}</Button>,props.saveHost)}
    <div className="resource-browser-top"><label className="resource-field"><input aria-label={t('resources.search')} placeholder={t('resources.search')} value={query} onChange={e=>setQuery(e.target.value)}/></label>
      {props.onManage&&<Button variant="outline" aria-haspopup="dialog" disabled={!ready||busy} onClick={()=>{onStop();props.onManage!();}}>{t('resources.manage')}</Button>}
      {props.selectionOnly&&bindingType==='instrument'&&<Button size="sm" variant="outline" disabled={busy||!!stale} onClick={newInstrument}>{t('definition.newInstrument')}</Button>}
      {props.expanded&&<div className="resource-library-tools">
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button size="sm" variant="outline"/>} disabled={busy}>
            <Plus size={14}/>{t('resources.createImport')}<ChevronDown size={12}/>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {(!bindingType||bindingType==='synth')&&<DropdownMenuSub>
              <DropdownMenuSubTrigger>{t('resources.newSource')}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuItem onClick={()=>openEditor(fresh('synth'))}>{t('resources.sourceControls')}</DropdownMenuItem>
                <DropdownMenuItem onClick={()=>openScSource(STARTER_SC_SOURCE,t('resources.scUntitled'))}>{t('resources.sourceCode')}</DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>}
            {!sourceSelection&&(!bindingType||bindingType==='instrument')&&<DropdownMenuItem onClick={newInstrument}>{t('definition.newInstrument')}</DropdownMenuItem>}
            <DropdownMenuItem disabled={!ready} title={t('resources.importHint')} onClick={()=>file.current?.click()}>{t('resources.import')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button size="sm" variant="ghost" aria-expanded={showSettings} aria-controls={settingsId} onClick={()=>setShowSettings(!showSettings)}>
          <Settings2 size={14}/>{t('resources.librarySettings')}
        </Button>
      </div>}
    </div>
    {props.expanded&&<section id={settingsId} hidden={!showSettings} className="resource-library-settings" aria-label={t('resources.librarySettings')}>
      <strong>{t('resources.folder')}{folderLibrary.connected?' · '+folderLibrary.name:''}</strong>
      {!folderLibrary.connected&&<p className="field-help">{t('resources.noFolder')}</p>}
      <div className="button-group"><Button variant="outline" disabled={busy} onClick={()=>void run(()=>folderLibrary.choose())}>{t(folderLibrary.connected?'resources.switch':'resources.choose')}</Button>
        {folderLibrary.connected&&<><Button variant="outline" disabled={busy} onClick={()=>void run(()=>folderLibrary.authorize())}>{t('resources.authorize')}</Button><Button variant="outline" disabled={busy} onClick={()=>void run(()=>folderLibrary.disconnect())}>{t('resources.disconnect')}</Button></>}</div>
      <RemoteLibrarySettings/>
    </section>}
    <div className="resource-filters">
      {!bindingType&&!sourceSelection&&<select aria-label={t('resources.all')} disabled={!!bindingType} value={kind} onChange={e=>setKind(e.target.value as LibraryKind|'')}><option value="">{t('phrase.all')}</option><option value="source">{t('phrase.source')}</option><option value="instrument">{t('resources.instrument')}</option><option value="sound">{t('phrase.clip')}</option></select>}
      {!bindingType&&<details className="resource-method"><summary>{t('phrase.technique')}{method?' · '+t('phrase.method.'+method):''}</summary><select aria-label={t('phrase.technique')} value={method} onChange={e=>setMethod(e.target.value)}>
        <option value="">{t('phrase.allMethods')}</option>{['synth','recording','mixed','unknown'].map(m=><option key={m} value={m}>{t('phrase.method.'+m)}</option>)}
      </select></details>}
      <select aria-label={t('resources.sources')} value={source} onChange={e=>setSource(e.target.value)}><option value="">{t('resources.sources')}</option>{folderLibrary.connected&&<option value="local">{folderLibrary.name}</option>}{subscriptions.map(s=><option key={s.id} value={"remote:"+s.id}>{s.name}</option>)}</select>
      <select aria-label={t('resources.category')} value={category} onChange={e=>setCategory(e.target.value)}><option value="">{t('library.all')}</option>{[...new Set(cards.map(c=>c.category))].sort().map(c=><option key={c} value={c}>{SOUND_CATEGORIES.includes(c as never)?t('library.'+c):c}</option>)}</select>
    </div>
    <div className="button-group resource-quick-filters">{(['all','favorites','recent']as const).map(filter=><Button variant="outline" key={filter} aria-pressed={preferences.filter===filter} onClick={()=>setPreferences(p=>({...p,filter}))}>{t('library.'+filter)}</Button>)}</div>
    <details className="resource-display"><summary>{t('library.display')}</summary><div className="button-group">{(['grid','list']as const).map(view=><Button variant="outline" key={view} aria-pressed={preferences.view===view} onClick={()=>setPreferences(p=>({...p,view}))}>{t('library.'+view)}</Button>)}</div></details>
    <p className="resource-count" role="status">{t('resources.visibleCount',visible.length)}{recordingCount>0&&' · '+t('resources.recordingCount',recordingCount)}</p>
    {!!matchingInstruments&&<p className="field-help resource-search-hint">{t('resources.matchingInstruments',matchingInstruments)} <Button variant="outline" onClick={()=>setKind('instrument')}>{t('resources.viewInstruments')}</Button></p>}
    {subscriptions.some(s=>s.enabled&&s.loading)&&<p role="status" className="field-help">{t('remote.loading')}</p>}
    {subscriptions.some(s=>s.enabled&&s.error)&&<p role="alert" className="field-help">{t('remote.problem')}</p>}
    {(libraryIssues.length>0||libraryError)&&<section className="resource-library-problems" aria-label={t('resources.localProblems',folderLibrary.name)}>
      <strong>{t('resources.localProblems',folderLibrary.name)}</strong>
      {libraryError&&<p role="alert">{libraryError}</p>}
      {libraryIssues[0]?.reason==='resources.libraryVersion'&&<p role="status">{t('resources.libraryVersionShort')}</p>}
      <details open={props.expanded||undefined}><summary>{t('resources.problemDetails')}</summary>
      {libraryIssues.length>0&&<>
        <p role="status">{t('resources.localProblemHint',entries.length,libraryIssues.length)}</p>
        <ul>{libraryIssues.map((issue,i)=><li key={i}>
          {issue.name&&<strong>{issue.name} · </strong>}<span>{t(issue.reason)}</span>
          <small>{t('resources.problemFile',issue.file)}</small>
        </li>)}</ul>
      </>}
      <div className="button-group">
        {libraryError&&folderLibrary.connected&&<Button variant="outline" disabled={busy} onClick={()=>void run(()=>folderLibrary.authorize())}>{t('resources.authorize')}</Button>}
        <Button variant="outline" disabled={busy} onClick={()=>void refresh()}>{t('resources.retryLibrary')}</Button>
        <Button variant="outline" disabled={busy} onClick={()=>void run(()=>folderLibrary.choose())}>{t('resources.chooseOtherLibrary')}</Button>
        {folderLibrary.connected&&<Button variant="outline" disabled={busy} onClick={()=>void run(()=>folderLibrary.disconnect())}>{t('resources.disconnect')}</Button>}
      </div>
      <small>{t('resources.problemFilesPreserved')}</small>
      </details>
    </section>}
    {bindingType&&!props.newInstrumentTrack&&<p className="field-help">{t(bindingType==='instrument'?'add.voiceHint':'resources.bindingHint')}</p>}
    {stale&&<p className="field-help" role="alert">{t('error.scopeChanged')}</p>}
    {props.initialDefinition&&<Button variant="outline" disabled={busy} onClick={()=>openEditor(resourceFromDefinition(props.initialDefinition!))}>{t(bindingType==='instrument'?'phrase.editVoice':'resources.fromCurrent')}</Button>}
    {sourceSelection&&<p className="field-help">{t('instrument.libraryHelp',sourceSelection.note)}</p>}
    {loadProgress&&<section className="resource-load-progress" aria-label={t('remote.preparing',loadProgress.name)}>
      <strong>{t('remote.preparing',loadProgress.name)}</strong>
      <p role="status">{loadProgress.phase==='definition'?t('remote.readDefinition'):t('remote.audioProgress',loadProgress.completed,loadProgress.total)}</p>
      <progress aria-label={loadProgress.phase==='definition'?t('remote.readDefinition'):t('remote.audioProgress',loadProgress.completed,loadProgress.total)} max={loadProgress.total||1} value={loadProgress.phase==='audio'?loadProgress.completed:undefined}/>
      <small>{t('remote.downloadBytes',(loadProgress.downloadedBytes/1048576).toFixed(1))}</small>
      <Button variant="outline" onClick={()=>{loadController.current?.abort();setLoadProgress(null);setStatus(t('remote.cancelled'));}}>{t('resources.cancel')}</Button>
    </section>}
    {!loadProgress&&(error||status||busy)&&<p role={error?'alert':'status'} className="resource-status">{error||(busy?t('resources.working'):status)}</p>}
    {!sourceSelection&&(kind===''||kind==='instrument')&&!query.trim()&&!source&&!category&&(!method||method==='synth')&&preferences.filter==='all'&&<section className="phrase-starters">
      <strong>{t('phrase.start')}</strong><div className="button-group">{(['drum','flute'] as const).map(voice => {
        const name = t('phrase.' + voice);
        const resource = () => resourceFromDefinition(createStarterVoice(voice, props.partNotes));
        const apply = () => void run(() => useResource(resource()));
        return bindingType === 'instrument' ? <div key={voice} role="group" aria-label={name} className="resource-variant">
          <span>{name}</span><div className="button-group">
            {previewButton('starter-' + voice, resource)}
            <Button disabled={busy || !ready || !!stale} onClick={apply}>{t(props.newInstrumentTrack ? 'add.notes' : 'grid.applyInstrument')}</Button>
          </div>
        </div> : <Button key={voice} variant="outline" disabled={busy || !ready || !!stale} onClick={apply}>{name}</Button>;
      })}</div></section>}
    <div className={'resource-cards resource-view-'+preferences.view}>{visible.slice(0,displayLimit).map(c=><article key={c.key} className="resource-card" aria-label={c.name} data-recording-id={c.recording?.id??(c.kind==='recording'?c.key:undefined)}>
      <header><strong>{c.name}</strong><button aria-label={t(preferences.favorites.includes(c.key)?'library.unfavorite':'library.favorite',c.name)} aria-pressed={preferences.favorites.includes(c.key)} onClick={()=>setPreferences(p=>({...p,favorites:p.favorites.includes(c.key)?p.favorites.filter(k=>k!==(c.key)):[...p.favorites,c.key]}))}>{preferences.favorites.includes(c.key)?'★':'☆'}</button></header>
      <div className="resource-badges"><span>{t(c.kind==='sound'?'phrase.clip':c.kind==='recording'||c.kind==='synth'?'phrase.source':'resources.instrument')}</span><span>{c.sourceLabel??t('resources.'+c.source)}</span>{c.entry&&<span>{t('resources.version',c.entry.version)}</span>}</div>
      {c.preview.length>0&&<Waveform data={Float32Array.from(c.preview)} label={c.name}/>}
      <p className="field-help">{c.description}</p>{c.variants&&c.variants.length>1&&<details className="resource-variants"><summary>{t('resources.chooseInstrumentVariant',c.variants.length)}</summary><div className="resource-variant-list">{c.variants.map(variant=><div className="resource-variant" key={variant.key}><span>{variant.name}</span><div className="button-group">{cardPreview(variant)}<Button disabled={busy||!ready||!!stale} onClick={()=>void run(async()=>{const base=latest.current,r=await loadCard(variant);remember(variant.key);await useResource(r,base);})}>{sourceSelection?t('instrument.bind',sourceSelection.note):t(props.newInstrumentTrack?'add.notes':previewPhrase?'grid.applyInstrument':bindingType?'resources.bind':cardAction(c.kind))}</Button></div></div>)}</div></details>}<div className="button-group">
        {cardPreview(c)}
        <Button disabled={busy||!ready||!!stale} onClick={()=>void run(async()=>{const base=latest.current,r=await loadCard(c);remember(c.key);await useResource(r,base);})}>{sourceSelection?t('instrument.bind',sourceSelection.note):t(props.newInstrumentTrack?'add.notes':previewPhrase?'grid.applyInstrument':bindingType?'resources.bind':cardAction(c.kind))}</Button>
      </div>{!sourceSelection&&!props.selectionOnly&&<details><summary>{t('resources.actions')}</summary><div className="button-group">
        <Button variant="outline" disabled={busy} onClick={()=>void run(async()=>{const destination=folderLibrary.destination,r=await loadCard(c);if(c.entry&&destination!==folderLibrary.destination)throw Error('resources.conflict');openEditor(r,!!c.entry);})}>{t('resources.edit')}</Button>
        {c.kind==='sound'&&!bindingType&&<Button variant="outline" disabled={busy||!ready} onClick={()=>void run(async()=>{const base=latest.current,destination=folderLibrary.destination,r=await loadCard(c);if(base!==latest.current||destination!==folderLibrary.destination)throw Error('error.scopeChanged');onOpen(resourceProject(r),c.entry?resourceOrigin(r,destination):undefined);})}>{t('resources.open')}</Button>}
        <Button variant="outline" disabled={busy} onClick={()=>void run(async()=>{const r=await loadCard(c);download(new Uint8Array(await packResource(r)).buffer,safeFilename(r.name)+'.sfresource','application/zip');})}>{t('resources.export')}</Button>
        {c.source==='remote'&&<Button variant="outline" disabled={busy||entries.some(e=>e.contentId===c.contentId)} onClick={()=>void run(async()=>{if(!folderLibrary.connected)await folderLibrary.choose();const destination=folderLibrary.destination,r=await loadCard(c);if((await folderLibrary.list()).some(e=>e.contentId===c.contentId)){setStatus(t('remote.downloaded'));return;}await folderLibrary.save(r,undefined,destination);setStatus(t('remote.downloaded'));})}>{t(entries.some(e=>e.contentId===c.contentId)?'remote.downloaded':'remote.download')}</Button>}
        {c.entry&&<Button variant="outline" disabled={busy} onClick={()=>setDeleting({...c.entry!,destination:folderLibrary.destination})}>{t('resources.delete')}</Button>}
      </div></details>}
    </article>)}</div>
    {visible.length>displayLimit&&<Button variant="outline" className="resource-load-more" onClick={()=>setDisplayLimit(n=>n+48)}>{t('resources.showMore',Math.min(48,visible.length-displayLimit),visible.length-displayLimit)}</Button>}
    {!visible.length&&(!libraryIsEmpty||!libraryStatusVisible)&&<p>{t(libraryIsEmpty?'phrase.savedLibraryEmpty':'resources.empty')}</p>}
    {editor&&<ResourceEditor initial={editor.resource} newInstrument={editor.newInstrument} owned={editor.owned} binding={!!bindingType&&!props.newInstrumentTrack} onClose={()=>{setEditor(null);props.onCloseEdit?.();}} currentAssets={props.currentAssets??project.assets} onUse={r=>useResource(r,editor.base)} onRender={onRender}
      onChooseSource={(midi,onSelect,label)=>setNoteSource({midi,onSelect,label})}
      saveAndBindNote={sourceSelection?.note} onSaved={sourceSelection?r=>useResource(r,editor.base):undefined}
      onPersisted={(r,destination)=>{if(editor.current&&editor.base===latest.current)props.onProjectSaved?.(editor.base,resourceOrigin(r,destination));}}
      onOpen={(r,owned,destination)=>{if(editor.base!==latest.current)throw Error('error.scopeChanged');onOpen(resourceProject(r),owned?resourceOrigin(r,destination):undefined);setEditor(null);}}
      onPreview={onPreview} playback={playback} onStop={onStop}/>}
    {noteSource&&<ResourceManager {...props} selectionOnly={false} newInstrumentTrack={false} editInitial={false} bindingType={undefined} onBind={undefined} initialDefinition={undefined} saveHost={null}
      sourceSelection={{note:noteSource.label??pitchName(noteSource.midi),onSelect:noteSource.onSelect}} onClose={()=>{onStop();setNoteSource(null);}}/>}
    {deleting&&<Dialog open onOpenChange={v=>{if(!v)setDeleting(null);}}><DialogContent><DialogTitle>{t('resources.delete')}</DialogTitle><p>{t('resources.deleteConfirm',deleting.name)}</p><div className="button-group"><Button variant="outline" disabled={busy} onClick={()=>setDeleting(null)}>{t('resources.cancel')}</Button><Button disabled={busy} onClick={()=>void run(async()=>{await folderLibrary.remove(deleting.id,deleting.version,deleting.destination);setDeleting(null);})}>{t('resources.delete')}</Button></div></DialogContent></Dialog>}
    <input hidden ref={file} type="file" accept={RESOURCE_FILE_ACCEPT} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void run(()=>fileImport(f));}}/>
  </div>;
}
