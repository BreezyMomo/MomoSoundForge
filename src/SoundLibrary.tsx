import type { RemoteLoadOptions, RemoteLoadProgress, SoundVariantGroup } from './remoteLibrary';
import { packResource } from './resourcePackage';
import { importLibraryFile, RESOURCE_FILE_ACCEPT } from './resourceFileImport';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Button, Dialog, DialogContent, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@momo/workbench/react';
import { ChevronDown, Ellipsis, Grid2X2, List, Play, Plus, Save, Settings2, Square } from 'lucide-react';
import { bundledEntries } from './bundledLibrary';
import { nativeEffectPresets } from './nativeEffectPresets';
import { resourceSearch, suggestedSearches } from './resourceSearch';
import { applyLibraryTrial, libraryAudioCache, libraryTrials, type LibraryTrial } from './libraryAudition';
import { encodeWav } from './engine';
import { burstPreview, SynthAudition } from './SynthAudition';
import { createStarterVoice } from './phraseEditing';
import { authoredSynth, BASIC_SYNTH, synthControlSummary, type SynthDefinition } from './synthesizers';
import { STARTER_SC_SOURCE } from './supercollider/authoredSynth';
import { t, language } from './i18n';
import { remoteLibraries } from './remoteSubscriptions';
import { RemoteLibrarySettings } from './RemoteLibrarySettings';
import { folderLibrary, myVersionLibrary, libraryReady, onLibraryChange, type ResourceEntry, type LibraryIssue } from './folderLibrary';
import { type GenerationMethod, resourceFromDefinition, resourceFromProject, resourceProject, type SoundResource, type ResourceKind } from './soundResources';
import { resourceOrigin, type ResourceOrigin } from './resourceOrigin';
import { ResourceEditor, resourceError } from './ResourceEditor';
import { uid, type Project, type RenderResult, type SampleAsset } from './model';
import { parseDefinition, remapDrumNotes, synthFromPlayer, type SoundDefinition, type InstrumentDefinition } from './soundDefinitions';
import { performanceEditorOptions, performanceEditorText, type PerformanceEditor } from './performanceEditors';
import { download, safeFilename } from './storage';
import { Waveform } from './Waveform';
import { isSoundCategory, rememberSound } from './libraryPreferences';
import { useResourcePreferences } from './useResourcePreferences';
import { pitchName } from './noteEditing';
import { noteCoverageIssue } from './noteCoverage';
import { nodeKey } from './nodeTree';
import { type RecordingSummary } from './recordingSources';
import './resources.css';

type Props = {
  project: Project; ready: boolean; playback: string|null; pendingPlayback?: string|null; saveHost?:HTMLElement|null;
  targetName?: string;
  currentAssets?: Project['assets'];
  standalone?: boolean;
  onPrepareAudition:()=>void;
  onAudition:(audio:()=>Promise<RenderResult>,key:string,signal?:AbortSignal)=>void;
  onInsert:(p:Project,kind?:ResourceKind)=>Promise<void>|void;onOpen?:(p:Project,origin?:ResourceOrigin)=>void;
  origin?:ResourceOrigin;onProjectSaved?:(p:Project,origin:ResourceOrigin)=>void;onPreview:(p:Project,key:string)=>void;onStop:()=>void;
  onRender:(p:Project)=>Promise<RenderResult>;onImportAudio:(file:File)=>Promise<SampleAsset>;
  selectionOnly?: boolean;
  canInsert?: boolean;
  bindingType?: 'synth'|'instrument'; onBind?:(d:SoundDefinition)=>void; stale?:boolean;
  initialDefinition?:SoundDefinition;
  editInitial?:boolean;
  partNotes?: import('./instruments').NoteEvent[];
  phraseRange?: { start: number; end: number };
  trackAudible?: boolean;
  onRenderPhrase?: (definition: InstrumentDefinition, solo: boolean) => Promise<RenderResult>;
  sourceSelection?: { note:string; onSelect:(resource:SoundResource)=>Promise<void>|void };
};
type LibraryKind='effect'|'instrument'|'sound';
type Card = {role?:'effect'|'instrument';search?:string;names?:string[];generation?:GenerationMethod;key:string;relatedKeys?:string[];name:string;kind:ResourceKind;source:'versions'|'local'|'remote'|'engine'|'project';sourceLabel?:string;contentId?:string;category:string;description:string;preview:number[];load:(complete?:boolean,options?:RemoteLoadOptions)=>Promise<SoundResource>;entry?:ResourceEntry;versionEntry?:ResourceEntry;recording?:RecordingSummary;variants?:Card[];variantGroup?:SoundVariantGroup};
function libraryKind(card:Card):LibraryKind {
  if(card.role)return card.role;
  if(card.kind==='synth'||card.kind==='recording'||card.variantGroup)return 'effect';
  return card.kind;
}
const categoryValue = (card: Card) => `${libraryKind(card)}:${card.category}`;
const categoryLabel = (id: string) => isSoundCategory(id) ? t('library.' + id) : id;
const adjustableCard = (card:Card) => card.kind !== "instrument" || card.source === "engine";
const trialKey = (card:Card) => JSON.stringify([card.key,card.contentId,card.entry?.version,card.versionEntry?.version,
  card.entry ? folderLibrary.destination : undefined]);
const filterKeys=(card:Card)=>[card.key,...card.relatedKeys??[]];
function projectSynthCards(project:Project, path:string[]=[], groups:string[]=[]):Card[] {
  return project.inputs.flatMap<Card>(layer=>{
    if(layer.player.type==='composition'&&layer.player.mix)
      return projectSynthCards(layer.player.mix,[...path,layer.id],[...groups,layer.name]);
    if(layer.player.type!=='synth')return [];
    return [{
      key:'project-source-'+nodeKey({path,id:layer.id}),name:layer.name,kind:'synth',source:'project',
      sourceLabel:[t('instrument.currentWork'),...groups].join(' / '),generation:'synth',
      category:'uncategorized',description:'',preview:[],
      load:async()=>resourceFromDefinition({...synthFromPlayer(project,layer.id),name:layer.name.trim().slice(0,120)||layer.player.synth?.name||t('definition.untitledSynth')})
    }];
  });
}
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
type EffectVariantCard = {key:string; name:string; members:Card[]};
function groupEffectCards(cards:Card[], english:boolean): (Card|EffectVariantCard)[] {
  const groups = new Map<string,EffectVariantCard>();
  const list: (Card|EffectVariantCard)[] = [];
  for (const card of cards) {
    const group = card.variantGroup;
    if (!group || libraryKind(card) !== 'effect') { list.push(card); continue; }
    const key = 'effect-group-' + JSON.stringify([group.id, card.category, group.names.zh, group.names.en]);
    const existing = groups.get(key);
    if (existing) existing.members.push(card);
    else {
      const item = {key, name:group.names[english?'en':'zh'], members:[card]};
      groups.set(key, item);
      list.push(item);
    }
  }
  return list.map(item => {
    if (!('members' in item)) return item;
    if (item.members.length === 1) return item.members[0];
    item.members.sort((a,b) => a.variantGroup!.order - b.variantGroup!.order);
    return item;
  });
}
function VersionControls({entry}:{entry:ResourceEntry}) {
  const [summary,setSummary] = useState(entry.toneSummary);
  useEffect(() => {
    if (entry.toneSummary !== undefined) return;
    let active = true;
    // Versions saved before summaries were indexed still carry the complete synth.
    void myVersionLibrary().then(library=>library.load(entry.id)).then(resource=>{
      if(active) setSummary(synthControlSummary(resource.payload as SynthDefinition));
    }).catch(()=>{});
    return () => { active=false; };
  },[entry.id,entry.toneSummary]);
  return summary ? <p className="version-controls">{summary}</p> : null;
}
export function SoundLibrary(props:Props) {
  const [manage,setManage]=useState(false);
  useEffect(()=>{const open=()=>setManage(true);window.addEventListener('soundforge-open-resources',open);return()=>window.removeEventListener('soundforge-open-resources',open);},[]);
  return <><ResourceBrowser {...props} expanded={props.standalone} onManage={props.standalone?undefined:()=>setManage(true)}/>{manage&&<ResourceManager {...props} onClose={()=>setManage(false)}/>}</>;
}
export function ResourceManager({onClose,...props}:Props&{onClose:()=>void}) {
  return <Dialog open onOpenChange={open=>{if(!open)onClose();}}><DialogContent className="resource-dialog resource-manager" showCloseButton={false}>
    <header className="resource-header"><DialogTitle>{props.sourceSelection?t('instrument.chooseFor',props.sourceSelection.note):t(props.bindingType==='instrument'?'add.chooseVoice':props.bindingType==='synth'?'inspector.choose.synth':props.selectionOnly?'add.library':'resources.title')}</DialogTitle><Button variant="ghost" onClick={onClose}>{t('resources.close')}</Button></header>
    <ResourceBrowser {...props} onCloseEdit={props.editInitial?onClose:undefined} sourceSelection={props.sourceSelection?{...props.sourceSelection,onSelect:async r=>{await props.sourceSelection!.onSelect(r);onClose();}}:undefined} saveHost={null} expanded={!props.selectionOnly} onOpen={props.onOpen?(p,origin)=>{props.onOpen!(p,origin);onClose();}:undefined} onInsert={async(p,kind)=>{await props.onInsert(p,kind);onClose();}} onBind={props.onBind?d=>{props.onBind!(d);onClose();}:undefined}/>
  </DialogContent></Dialog>;
}
function ResourceBrowser(props:Props&{expanded?:boolean;onManage?:()=>void;onCloseEdit?:()=>void}) {
  const {project,ready,playback,onInsert,onOpen,onPreview,onStop,onImportAudio,onRender,bindingType,onBind,stale,sourceSelection}=props;
  const [entries,setEntries]=useState<ResourceEntry[]>([]),[query,setQuery]=useState(''),[kind,setKind]=useState<LibraryKind|''>(bindingType==='instrument'?'instrument':sourceSelection||bindingType==='synth'?'effect':''),[source,setSource]=useState('');
  const [tuning,setTuning]=useState<{resource:SoundResource;key:string;base:Project}|null>(null);
  const [renderTrial]=useState(libraryAudioCache);
  const auditionSerial=useRef(0);
  const [versions,setVersions]=useState<ResourceEntry[]>([]);
  const [method,setMethod]=useState('');
  const [libraryIssues,setLibraryIssues]=useState<LibraryIssue[]>([]),[libraryError,setLibraryError]=useState('');
  const [error,setError]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false);
  const [loadProgress,setLoadProgress]=useState<(RemoteLoadProgress&{name:string})|null>(null);
  const loadController=useRef<AbortController|null>(null);
  const [editor,setEditor]=useState<{resource:SoundResource;owned:boolean;base:Project;current?:boolean;newInstrument?:boolean}|null>(()=>props.editInitial && props.initialDefinition ? {resource:resourceFromDefinition(props.initialDefinition),owned:false,base:project,current:true} : null),[deleting,setDeleting]=useState<(ResourceEntry&{destination:number;personalVersion?:boolean})|null>(null);
  const [noteSource,setNoteSource]=useState<{midi:number;label?:string;onSelect:(r:SoundResource)=>Promise<void>}|null>(null);
  const [preferences,setPreferences]=useResourcePreferences();
  const [showSettings,setShowSettings]=useState(false);
  const settingsId=useId();
  const [displayLimit,setDisplayLimit]=useState(48);
  const [expandedEffects,setExpandedEffects]=useState<string|null>(null);
  const file=useRef<HTMLInputElement>(null),latest=useRef(project),alive=useRef(true);
  latest.current=project;
  const refresh=async()=>{try{await libraryReady;const report=await folderLibrary.inspect();if(alive.current){setEntries(report.entries);setLibraryIssues(report.issues);setLibraryError('');}}catch(e){if(alive.current){setEntries([]);setLibraryIssues([]);setLibraryError(resourceError(e));}}};
  useEffect(()=>{
    let active=true, revision=0;
    const refreshVersions=async()=>{
      if (!navigator.storage?.getDirectory) return;
      const request=++revision;
      try {
        const rows=await (await myVersionLibrary()).list("synth");
        if(active && request===revision) setVersions(rows);
      } catch(error) { if(active && request===revision) setError(resourceError(error)); }
    };
    void refreshVersions();
    const off=onLibraryChange(()=>void refreshVersions());
    return ()=>{active=false; off();};
  },[]);
  useEffect(()=>{alive.current=true;void refresh();
    const off=onLibraryChange(()=>void refresh());return()=>{alive.current=false;loadController.current?.abort();off();};},[]);
  const run=async(fn:()=>Promise<void>|void)=>{if(busy)return;setBusy(true);setError('');setStatus('');try{await fn();}catch(e){if((e as DOMException).name!=='AbortError'&&alive.current)setError(resourceError(e));}finally{if(alive.current){setBusy(false);setLoadProgress(null);}}};
  const remember=(key:string)=>setPreferences(p=>({...p,recent:rememberSound(p.recent,key)}));
  const openEditor=(resource:SoundResource,owned=false,base=latest.current,current=false)=>setEditor({resource,owned,base,current});
  const newInstrument=(mode:PerformanceEditor)=>void run(async()=>{
    const base=latest.current;
    const definition=await mode.create();
    if(definition.instrument.performance?.kind!==mode.id) throw Error('resources.invalid');
    const resource=resourceFromDefinition(definition);
    if(!alive.current)return;
    if(base!==latest.current)throw Error('error.scopeChanged');
    setEditor({resource,owned:false,base,newInstrument:true});
  });
  const instrumentOptions=performanceEditorOptions().map(mode=>
    <DropdownMenuItem key={mode.id} onClick={()=>newInstrument(mode)}>{performanceEditorText(mode,mode.nameKey)}</DropdownMenuItem>);
  const openScSource=(source:string,name:string)=>openEditor(resourceFromDefinition(authoredSynth(source,name,uid())));
  const useResource=async(r:SoundResource,base:Project=latest.current)=>{
    if(stale||base!==latest.current)throw Error('error.scopeChanged');
    onStop();if(sourceSelection){if(r.kind!=='recording'&&r.kind!=='synth')throw Error('instrument.invalidSource');await sourceSelection.onSelect(r);}
    else if(bindingType){if(r.kind!==bindingType||!onBind)throw Error('definition.typeMismatch');onBind(parseDefinition(r.payload));}
    else await onInsert({...resourceProject(r),name:r.name},r.kind);setEditor(null);
  };
  const subscriptions=useSyncExternalStore(remoteLibraries.subscribe,remoteLibraries.snapshot);
  useEffect(()=>{remoteLibraries.start();},[]);
  useEffect(()=>{if(source==='versions'&&!versions.length)setSource('');},[source,versions]);
  useEffect(()=>{if(source==='local'&&!folderLibrary.connected)setSource('');},[source,entries]);
  useEffect(()=>{if(source.startsWith('remote:')&&!subscriptions.some(s=>'remote:'+s.id===source))setSource('');},[source,subscriptions]);
  const remoteCards=new Map<string,Card>();
  for(const subscription of subscriptions){
    if(!subscription.enabled||!subscription.index||source.startsWith('remote:')&&source!==`remote:${subscription.id}`)continue;
    const loader=remoteLibraries.loader(subscription);
    for(const entry of subscription.index.entries){
      const existing=remoteCards.get(entry.contentId);
      if(existing){existing.sourceLabel+=' · '+subscription.name;existing.variantGroup??=entry.variantGroup;continue;}
      const name=entry.names?.[language.interfaceLanguage().startsWith('zh')?'zh':'en']??entry.name;
      remoteCards.set(entry.contentId,{key:'remote-'+entry.contentId,generation:entry.generation,contentId:entry.contentId,name,names:Object.values(entry.names??{}),kind:entry.kind,source:'remote',sourceLabel:subscription.name,category:entry.category,description:entry.description,preview:entry.preview,variantGroup:entry.variantGroup,
        load:async(complete=true,options)=>({...await loader(entry,complete,options),name,id:entry.contentId})});
    }
  }
  const loadCard=async(c:Card,complete=true)=>{
    if(c.source!=='remote' && !(c.source==='engine' && c.generation!=='synth'))return c.load(complete);
    const controller=new AbortController();loadController.current=controller;
    try{return await c.load(complete,{signal:controller.signal,onProgress:p=>{if(alive.current)setLoadProgress({...p,name:c.name});}});}
    finally{if(loadController.current===controller)loadController.current=null;if(alive.current)setLoadProgress(null);}
  };
  const renderPhrase = bindingType === 'instrument' ? props.onRenderPhrase : undefined;
  const [soloPreview, setSoloPreview] = useState(props.trackAudible === false);
  const activeCandidate = useRef<{
    card: Card;
    definition: Promise<SoundResource>;
    audio: Map<boolean, RenderResult>;
  } | undefined>(undefined);
  const previewDisabled = busy || !ready || (!!renderPhrase && !!stale);
  const previewKey = (card: Card, solo = soloPreview) =>
    (renderPhrase ? `phrase-preview-${solo ? "solo" : "mix"}-` : "resource-preview-") + card.key;
  const clipAudio=(key:string,resource:SoundResource,trial:LibraryTrial|undefined) =>
    renderTrial(JSON.stringify([key,trial]),applyLibraryTrial(resource,trial),onRender);
  async function downloadClip(key:string,resource:SoundResource,trial:LibraryTrial|undefined) {
    const audio=await clipAudio(key,resource,trial);
    if(alive.current)download(encodeWav(audio),safeFilename(resource.name)+'.wav','audio/wav');
  }
  function togglePreview(card: Card, solo = soloPreview, switching = false) {
    const key = previewKey(card, solo);
    if (playback === key) { onStop(); return; }
    if (previewDisabled) return;
    void run(async () => {
      remember(card.key);
      // Retain only this candidate's two short excerpts while comparing in the dialog.
      const previous = switching ? activeCandidate.current : undefined;
      const loading = previous?.definition ?? loadCard(card, !!renderPhrase);
      const trial = previous ?? { card, definition: loading, audio: new Map<boolean, RenderResult>() };
      if (renderPhrase) activeCandidate.current = trial;
      // Start Web Audio in the click handler, even when fetching the definition takes longer than the gesture.
      props.onAudition(async () => {
        const resource = await loading;
        if (!alive.current) throw new DOMException('Closed', 'AbortError');
        if (renderPhrase) {
          const cached = trial.audio.get(solo);
          if (cached) return cached;
          const candidate = parseDefinition(resource.payload);
          if (candidate.schema !== 'momo.instrument/v1') throw Error('definition.typeMismatch');
          const previous = props.initialDefinition;
          const notes = previous?.schema === 'momo.instrument/v1'
            ? remapDrumNotes(props.partNotes ?? [], previous.instrument, candidate.instrument)
            : props.partNotes;
          const missing = notes?.filter(n => noteCoverageIssue(candidate.instrument, n)).length;
          if (missing) setStatus(t('grid.uncovered', missing));
          try {
            const excerpt = await renderPhrase(candidate, solo);
            trial.audio.set(solo, excerpt);
            return excerpt;
          } catch (error) {
            if (alive.current && activeCandidate.current === trial && error instanceof Error && error.message === "error.renderBudget")
              setError(t("resources.phraseBudget"));
            throw error;
          }
        }
        const id=trialKey(card);
        return clipAudio(id,resource,libraryTrials.get(id));
      },key);
      await loading;
    });
  }
  function cardPreview(card: Card) {
    const active = playback === previewKey(card);
    const iconLabel = adjustableCard(card) ? card.name : undefined;
    const action = t(active ? 'resources.stop' : renderPhrase ? 'grid.previewPhrase' : 'resources.listen');
    return <Button variant={iconLabel ? "ghost" : "outline"} size={iconLabel ? "icon-sm" : "default"}
      aria-label={iconLabel ? action + ' · ' + iconLabel : undefined} title={iconLabel ? action : undefined}
      disabled={previewDisabled && !active} aria-pressed={active}
      onClick={() => togglePreview(card)}>{iconLabel ? (active ? <Square size={14}/> : <Play size={14}/>) : action}</Button>;
  }
  const actionLabel = (card: Card) => {
    if (sourceSelection) return t('instrument.bind',sourceSelection.note);
    if (bindingType) return t(bindingType === 'instrument' ? 'grid.applyInstrument' : 'resources.bind');
    if (props.standalone) return t('resources.use');
    return t(card.kind === 'instrument' ? 'resources.addTrack' : libraryKind(card) === 'sound' ? 'resources.addClip' : 'resources.addEffect');
  };
  const locals=entries.map<Card>(entry=>({key:'local-'+entry.id,contentId:entry.contentId,generation:entry.generation,name:entry.name,kind:entry.kind,source:'local',sourceLabel:folderLibrary.name,category:entry.category,description:entry.description,preview:entry.preview,entry,load:()=>folderLibrary.load(entry.id)}));
  const english=!language.interfaceLanguage().startsWith('zh');
  const nativeEffects=nativeEffectPresets.map<Card>(preset=>{
    const name=t(`add.${preset.type}`);
    return {key:preset.id, name, kind:'sound', role:'effect', source:'engine',
      generation:'synth', category:preset.category, description:t('sfx.engineSource'),
      search:t(`${preset.type}.defaultName`), preview:preset.preview,
      load:async()=>preset.load(name)};
  });
  const presets=bundledEntries.map<Card>(entry=>{
    const preset=entry.enginePreset;
    const starter=preset==='drum'||preset==='flute'?preset:undefined;
    const category=english&&!isSoundCategory(entry.category)?entry.family:entry.category;
    // Keep existing favorite and recent keys while browsing one offline catalog.
    const key=entry.libraryKey??(starter?'starter-'+starter:entry.id);
    return {key,contentId:entry.contentId,kind:entry.kind,role:entry.role,name:entry.names[english?'en':'zh'],category,
      names:Object.values(entry.names),source:'engine',sourceLabel:entry.kind==='synth'?'SuperCollider':t('library.builtin'),
      description:entry.generation==='mixed'?t('phrase.mixedInstrument'):entry.describe(english),search:entry.search,generation:entry.generation,
      preview:entry.role==='effect'?entry.preview:[],variantGroup:entry.variantGroup,
      load:async(complete,options)=>starter&&props.partNotes?.length&&entry.generation==="synth"
        ? {...resourceFromDefinition(createStarterVoice(starter,props.partNotes)),category}
        : entry.load(english,complete,options)
    };
  });
  const projectSources=sourceSelection ? projectSynthCards(project) : [];
  const versionCards=versions.map<Card>(entry=>({
    key:'version-'+entry.id,versionEntry:entry,name:entry.name,source:'versions',kind:entry.kind,
    category:entry.category,description:entry.description,generation:'synth',preview:entry.preview,
    sourceLabel:t('resources.myVersions'),load:async()=>(await myVersionLibrary()).load(entry.id),
  }));
  const cards=[...projectSources,...versionCards,...nativeEffects,...presets,...remoteCards.values(),...locals];
  const libraryIsEmpty=!versionCards.length&&!projectSources.length&&!presets.length&&entries.length===0&&!subscriptions.some(s=>s.enabled&&s.index?.entries.length);
  const libraryStatusVisible=subscriptions.some(s=>s.enabled&&(s.loading||s.error));
  const [category,setCategory]=useState('');
  useEffect(()=>setDisplayLimit(48),[query,kind,method,source,category,preferences.filter]);
  const compatible=(c:Card)=>(!sourceSelection||c.kind==='recording'||c.kind==='synth')&&(!bindingType||c.kind===bindingType);
  const rank = resourceSearch(query);
  const rankCard = (card:Card, search = rank) => search([card.name,...card.names??[]],
    [card.search,card.description,card.category,card.sourceLabel,libraryKind(card)==='effect'?t('add.effects'):'',
      categoryLabel(card.category)].join(' '));
  const matchesFilters=(c:Card)=>(!method||(c.kind==='synth'||c.kind==='recording'?c.kind:c.generation??'unknown')===method)&&(!source||c.source===source||source.startsWith('remote:')&&c.source==='remote')&&(!category||categoryValue(c)===category)&&
    (preferences.filter==='all'||filterKeys(c).some(key=>(preferences.filter==='favorites'?preferences.favorites:preferences.recent).includes(key)));
  const hasQuery=!!query.trim();
  const scores = new Map<Card,number>();
  const matches=(c:Card)=>{
    if (!matchesFilters(c)) return false;
    if (!hasQuery) return true;
    const score = rankCard(c);
    scores.set(c,score);
    return score > 0;
  };
  const matchingInstruments=!sourceSelection&&!bindingType&&query.trim()&&kind!==''&&kind!=='instrument'?cards.filter(c=>c.kind==='instrument'&&matches(c)).length:0;
  const matchesKind=(c:Card)=>!kind||libraryKind(c)===kind;
  const candidates=cards.filter(c=>compatible(c)&&matchesKind(c));
  const visibleRaw=candidates.filter(matches);
  if (hasQuery) visibleRaw.sort((a,b) => scores.get(b)! - scores.get(a)!);
  const suggestions = !visibleRaw.length && query.trim() ? suggestedSearches(query,english).filter(term=>{
    const search=resourceSearch(term);
    return candidates.some(c=>matchesFilters(c)&&rankCard(c,search)>0);
  }).slice(0,3) : [];
  const categoryGroups = [
    {kind:'effect', label:t('add.effects')},
    {kind:'instrument', label:t('resources.instrument')},
    {kind:'sound', label:t('phrase.clip')},
  ].map(group => {
    const values = new Set(candidates.filter(c => libraryKind(c) === group.kind).map(c => c.category));
    return {...group, options:[...values].sort((a,b) => categoryLabel(a).localeCompare(categoryLabel(b),language.interfaceLanguage()))
      .map(id => <option key={id} value={`${group.kind}:${id}`}>{categoryLabel(id)}</option>)};
  }).filter(group => group.options.length);
  const visibleCards=groupInstrumentCards(visibleRaw)
    .sort((a,b)=>preferences.filter==='recent'?Math.min(...filterKeys(a).map(k=>preferences.recent.indexOf(k)).filter(i=>i>=0))-Math.min(...filterKeys(b).map(k=>preferences.recent.indexOf(k)).filter(i=>i>=0)):0);
  const visible=groupEffectCards(visibleCards,english);
  const shown=visible.slice(0,displayLimit);
  const expandedGroup=shown.find((item):item is EffectVariantCard=>'members' in item&&item.key===expandedEffects);
  const displayedGroupKey=expandedGroup?.key;
  useEffect(()=>{
    if(expandedEffects&&!displayedGroupKey)setExpandedEffects(null);
  },[expandedEffects,displayedGroupKey]);
  const recordingCount=visibleCards.filter(c=>c.kind==='recording').length;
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
  const useCard=(c:Card)=>void run(async()=>{
    const base=latest.current,r=await loadCard(c);
    remember(c.key);
    await useResource(applyLibraryTrial(r,libraryTrials.get(trialKey(c))),base);
  });
  const useDisabled=busy||!ready||!!stale||(!sourceSelection&&!bindingType&&props.canInsert===false);
  const adjustCard=(c:Card)=>void run(async()=>{
    const base=latest.current,resource=await loadCard(c);
    if(base!==latest.current)throw Error('error.scopeChanged');
    onStop();remember(c.key);
    if(resource.kind!=='instrument'&&!bindingType&&!sourceSelection)setTuning({resource,key:trialKey(c),base});
    else openEditor(resource,false,base);
  });
  const exportCard=(c:Card)=>void run(async()=>{
    const id=trialKey(c);
    await downloadClip(id,await loadCard(c),libraryTrials.get(id));
  });
  const favoriteLabel=(c:Card)=>t(preferences.favorites.includes(c.key)?'library.unfavorite':'library.favorite',c.name);
  const toggleFavorite=(c:Card)=>setPreferences(p=>({...p,favorites:p.favorites.includes(c.key)?p.favorites.filter(k=>k!==c.key):[...p.favorites,c.key]}));
  function cardMenu(c:Card) {
    if(sourceSelection||props.selectionOnly||(c.source==='engine'&&!props.expanded))return null;
    return <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm"/>} aria-label={t('tree.moreActions',c.name)} title={t('resources.actions')}><Ellipsis size={15}/></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
          <DropdownMenuItem disabled={busy} onClick={()=>void run(async()=>{const destination=folderLibrary.destination,r=await loadCard(c);if(c.entry&&destination!==folderLibrary.destination)throw Error('resources.conflict');openEditor(r,!!c.entry);})}>{t('resources.edit')}</DropdownMenuItem>
          {c.kind==='sound'&&!bindingType&&onOpen&&<DropdownMenuItem disabled={busy||!ready} onClick={()=>void run(async()=>{const base=latest.current,destination=folderLibrary.destination,r=await loadCard(c);if(base!==latest.current||destination!==folderLibrary.destination)throw Error('error.scopeChanged');onOpen(resourceProject(r),c.entry?resourceOrigin(r,destination):undefined);})}>{t('resources.open')}</DropdownMenuItem>}
          <DropdownMenuItem disabled={busy} onClick={()=>void run(async()=>{const r=await loadCard(c);download(new Uint8Array(await packResource(r)).buffer,safeFilename(r.name)+'.sfresource','application/zip');})}>{t('resources.export')}</DropdownMenuItem>
          {c.source==='remote'&&<DropdownMenuItem disabled={busy||entries.some(e=>e.contentId===c.contentId)} onClick={()=>void run(async()=>{if(!folderLibrary.connected)await folderLibrary.choose();const destination=folderLibrary.destination,r=await loadCard(c);if((await folderLibrary.list()).some(e=>e.contentId===c.contentId)){setStatus(t('remote.downloaded'));return;}await folderLibrary.save(r,undefined,destination);setStatus(t('remote.downloaded'));})}>{t(entries.some(e=>e.contentId===c.contentId)?'remote.downloaded':'remote.download')}</DropdownMenuItem>}
          {c.versionEntry&&<DropdownMenuItem disabled={busy} onClick={()=>void run(async()=>{
            const library=await myVersionLibrary();
            setDeleting({...c.versionEntry!,destination:library.destination,personalVersion:true});
          })}>{t('resources.delete')}</DropdownMenuItem>}
          {c.entry&&<DropdownMenuItem disabled={busy} onClick={()=>setDeleting({...c.entry!,destination:folderLibrary.destination})}>{t('resources.delete')}</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>;
  }
  function renderCard(c:Card,group?:EffectVariantCard) {
    const title=group?.name??c.name;
    const groupOpen=group?.key===expandedEffects;
    const groupAction=group&&t(groupOpen?'resources.collapseNamedSoundVariants':'resources.expandNamedSoundVariants',title,group.members.length);
    return <article key={group?.key??c.key} className={'resource-card'+(adjustableCard(c)?' resource-engine-card':'')} aria-label={title} data-recording-id={c.recording?.id??(c.kind==='recording'?c.key:undefined)}
      data-previewable={!previewDisabled||undefined} data-playing={playback===previewKey(c)||undefined}
      data-group-open={groupOpen||undefined}
      onClick={event => {
        const target = event.target;
        if (event.defaultPrevented || !(target instanceof Element) || !event.currentTarget.contains(target)) return;
        const action = target.closest('button, a, input, select, textarea, details, [role="button"]');
        if (event.currentTarget.contains(action)) return;
        const selection = window.getSelection();
        if (selection && !selection.isCollapsed && event.currentTarget.contains(selection.anchorNode)) return;
        togglePreview(c);
      }}>
      <header>{adjustableCard(c) && cardPreview(c)}
        <strong>{title}</strong>
        {group&&<Button type="button" variant="outline" size="xs" className="resource-effect-group-toggle"
          aria-expanded={groupOpen} aria-label={groupAction} title={groupAction} onClick={()=>toggleEffectGroup(group)}>
          <span aria-hidden="true">{group.members.length}</span><ChevronDown size={14} aria-hidden="true"/>
        </Button>}
        <button type="button" className="resource-favorite" aria-label={favoriteLabel(c)} aria-pressed={preferences.favorites.includes(c.key)} onClick={()=>toggleFavorite(c)}>{preferences.favorites.includes(c.key)?'★':'☆'}</button>
        {cardMenu(c)}
      </header>
      <div className="resource-badges"><span>{t(libraryKind(c)==='effect'?'add.effects':c.kind==='instrument'?'resources.instrument':'phrase.clip')}</span>
        <span>{c.source==='engine'?c.description:c.sourceLabel??t('resources.'+c.source)}</span>{c.entry&&<span>{t('resources.version',c.entry.version)}</span>}
        {libraryTrials.has(trialKey(c))&&<span>{t('resources.trialAdjusted')}</span>}
        {props.pendingPlayback === previewKey(c) && <span role="status">{t('resources.preparingPreview')}</span>}</div>
      {c.versionEntry && <VersionControls entry={c.versionEntry}/>}
      {c.preview.length>0&&<Waveform data={Float32Array.from(c.preview)} label={c.name}/>}
      {c.description && c.source!=='engine' && libraryKind(c)!=='effect' && <p className="field-help">{c.description}</p>}
      {c.variants&&c.variants.length>1&&<details className="resource-variants"><summary>{t('resources.chooseInstrumentVariant',c.variants.length)}</summary><div className="resource-variant-list">{c.variants.map(variant=><div className="resource-variant" key={variant.key}><span>{variant.name}</span><div className="button-group">{cardPreview(variant)}<Button disabled={busy||!ready||!!stale} onClick={()=>void run(async()=>{const base=latest.current,r=await loadCard(variant);remember(variant.key);await useResource(r,base);})}>{actionLabel(variant)}</Button></div></div>)}</div></details>}<div className="button-group">
        {adjustableCard(c) ? <Button variant="secondary" size="sm" disabled={busy||!ready||!!stale} onClick={()=>adjustCard(c)}>{t(c.kind==='instrument'?'grid.editInstrument':'sfx.adjust')}</Button> : cardPreview(c)}
        {!bindingType&&!sourceSelection&&!props.selectionOnly&&c.kind!=='instrument'&&
          <Button size="sm" variant={props.standalone?'default':'outline'} disabled={busy||!ready} onClick={()=>exportCard(c)}>{t('export.downloadFormat','WAV')}</Button>}
        <Button variant={props.standalone?'outline':'default'} size={adjustableCard(c)?'sm':'default'} disabled={useDisabled} onClick={()=>useCard(c)}>{actionLabel(c)}</Button>
      </div>
    </article>;
  }
  function toggleEffectGroup(group:EffectVariantCard) {
    if(expandedGroup?.members.slice(1).some(c=>[playback,props.pendingPlayback].includes(previewKey(c))))onStop();
    setExpandedEffects(expandedEffects===group.key?null:group.key);
  }
  return <div className={'resource-browser '+(props.expanded?'resource-browser-expanded':'')}>
    {renderPhrase && props.phraseRange && <div className="resource-phrase-hint">
      <div className="button-group" role="group" aria-label={t("resources.listeningMode")}>
        {[true, false].map(solo => <Button key={String(solo)} size="sm"
          variant={solo === soloPreview ? "secondary" : "outline"} aria-pressed={solo === soloPreview}
          disabled={previewDisabled || (!solo && props.trackAudible === false)}
          onClick={() => {
            if (solo === soloPreview) return;
            const candidate = activeCandidate.current?.card;
            setSoloPreview(solo);
            if (candidate && playback === previewKey(candidate)) togglePreview(candidate, solo, true);
          }}>{t(solo ? "resources.soloPhrase" : "resources.mixPhrase")}</Button>)}
      </div>
      <span>{t("resources.phraseHint", Number(props.phraseRange.start.toFixed(2)), Number(props.phraseRange.end.toFixed(2)))}</span>
      {props.trackAudible === false && <span role="status">{t("resources.previewMuted")}</span>}
    </div>}
    {props.saveHost && createPortal(
      <Button variant="outline" aria-label={t("resources.current")} title={t("resources.current")} disabled={!ready || busy} onClick={current}>
        <Save size={15} aria-hidden="true" /><span>{t("resources.current")}</span>
      </Button>, props.saveHost)}
    {!props.standalone && !sourceSelection && !bindingType && <p className="resource-target" title={props.targetName??project.name}>{t("resources.target",props.targetName??project.name)}</p>}
    <div className="resource-browser-top"><label className="resource-field"><input aria-label={t('resources.search')} placeholder={t('resources.search')} value={query} onChange={e=>setQuery(e.target.value)}/></label>
      {props.onManage && <Button variant="outline" className="resource-manage" aria-haspopup="dialog"
        title={t("resources.manage")} aria-label={t("resources.manage")} disabled={!ready || busy}
        onClick={() => { onStop(); props.onManage!(); }}>
        <Settings2 size={15} aria-hidden="true" /><span>{t("resources.manage")}</span>
      </Button>}
      {props.selectionOnly&&bindingType==='instrument'&&<DropdownMenu>
        <DropdownMenuTrigger render={<Button size="sm" variant="outline"/>} disabled={busy||!!stale}>{t('definition.newInstrument')}<ChevronDown size={12}/></DropdownMenuTrigger>
        <DropdownMenuContent align="end">{instrumentOptions}</DropdownMenuContent>
      </DropdownMenu>}
      {props.expanded&&<div className="resource-library-tools">
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button size="sm" variant="outline"/>} disabled={busy}>
            <Plus size={14}/>{t('resources.createImport')}<ChevronDown size={12}/>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {(!bindingType||bindingType==='synth')&&<DropdownMenuSub>
              <DropdownMenuSubTrigger>{t('resources.newSource')}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuItem onClick={()=>openEditor(resourceFromDefinition({...structuredClone(BASIC_SYNTH),id:uid(),name:t('definition.untitledSynth')}))}>{t('resources.sourceControls')}</DropdownMenuItem>
                <DropdownMenuItem onClick={()=>openScSource(STARTER_SC_SOURCE,t('resources.scUntitled'))}>{t('resources.sourceCode')}</DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>}
            {!sourceSelection&&(!bindingType||bindingType==='instrument')&&<DropdownMenuSub>
              <DropdownMenuSubTrigger>{t('definition.newInstrument')}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>{instrumentOptions}</DropdownMenuSubContent>
            </DropdownMenuSub>}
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
      {!bindingType&&!sourceSelection&&<select aria-label={t('resources.all')} value={kind} onChange={e=>{setKind(e.target.value as LibraryKind|'');setCategory('');}}><option value="">{t('phrase.all')}</option><option value="effect">{t('add.effects')}</option><option value="instrument">{t('resources.instrument')}</option><option value="sound">{t('phrase.clip')}</option></select>}
      <select aria-label={t('resources.category')} value={category} onChange={e=>setCategory(e.target.value)}>
        <option value="">{t('resources.allCategories')}</option>
        {categoryGroups.length===1 ? categoryGroups[0].options : categoryGroups.map(group =>
          <optgroup key={group.kind} label={group.label}>{group.options}</optgroup>)}
      </select>
      {!bindingType&&<select aria-label={t('phrase.technique')} value={method} onChange={e=>setMethod(e.target.value)}>
        <option value="">{t('phrase.technique')}</option>{['synth','recording','mixed','unknown'].map(m=><option key={m} value={m}>{t('phrase.method.'+m)}</option>)}
      </select>}
      <select aria-label={t('resources.sources')} value={source} onChange={e=>setSource(e.target.value)}><option value="">{t('resources.sources')}</option>{versions.length>0&&<option value="versions">{t("resources.myVersions")}</option>}{projectSources.length>0&&<option value="project">{t('instrument.currentWork')}</option>}{presets.length>0&&<option value="engine">{t('sfx.engineSource')}</option>}{folderLibrary.connected&&<option value="local">{folderLibrary.name}</option>}{subscriptions.map(s=><option key={s.id} value={"remote:"+s.id}>{s.name}</option>)}</select>
    </div>
    <div className="resource-results-toolbar">
      <div className="button-group resource-quick-filters">{(['all','favorites','recent']as const).map(filter=><Button variant="ghost" size="sm" key={filter} aria-pressed={preferences.filter===filter} onClick={()=>setPreferences(p=>({...p,filter}))}>{t('library.'+filter)}</Button>)}</div>
      <div className="resource-view-tools"><span className="resource-count" role="status">{t('resources.visibleCount',visibleCards.length)}{recordingCount>0&&' · '+t('resources.recordingCount',recordingCount)}</span>
        <Button variant="ghost" size="icon-sm" aria-label={t(preferences.view==='grid'?'resources.switchList':'resources.switchGrid')} title={t(preferences.view==='grid'?'resources.switchList':'resources.switchGrid')} onClick={()=>setPreferences(p=>({...p,view:p.view==='grid'?'list':'grid'}))}>
          {preferences.view==='grid'?<List size={15}/>:<Grid2X2 size={15}/>}
        </Button>
      </div>
    </div>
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
    {bindingType&&<p className="field-help">{t(bindingType==='instrument'?'add.voiceHint':'resources.bindingHint')}</p>}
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
    <div className={'resource-cards resource-view-'+preferences.view}>{shown.flatMap(item=>{
      if(!('members' in item))return [renderCard(item)];
      const cover=renderCard(item.members[0],item);
      if(item.key!==expandedEffects)return [cover];
      return [cover,...item.members.slice(1).map(card=>renderCard(card))];
    })}</div>
    {visible.length>displayLimit&&<Button variant="outline" className="resource-load-more" onClick={()=>setDisplayLimit(n=>n+48)}>{t('resources.showMore',Math.min(48,visible.length-displayLimit),visible.length-displayLimit)}</Button>}
    {!visible.length&&(!libraryIsEmpty||!libraryStatusVisible)&&<p>{t(libraryIsEmpty?'phrase.savedLibraryEmpty':'resources.empty')}</p>}
    {suggestions.length>0&&<div className="button-group"><span>{t("resources.trySearch")}</span>{suggestions.map(term=><Button key={term} variant="outline" size="sm" onClick={()=>setQuery(term)}>{term}</Button>)}</div>}
    {!visible.length&&hasQuery&&<Button variant="outline" size="sm" onClick={()=>setQuery("")}>{t("resources.clearSearch")}</Button>}
    {tuning && <SynthAudition key={tuning.key} trialKey={tuning.key} resource={tuning.resource} busy={busy} versionNames={versions.map(v=>v.name)} onSaveVersion={async(resource,name)=>{
      const library=await myVersionLibrary();
      return (await library.save({...resource,id:uid(),version:1,name,preview:[]})).name;
    }} onPreparePreview={props.onPrepareAudition} onStopPreview={onStop}
      previewId={props.pendingPlayback ?? playback}
      onPreview={(trial, signal, burst) => props.onAudition(async () => {
        const audio = await clipAudio(tuning.key, tuning.resource, trial);
        return burst ? burstPreview(audio) : audio;
      }, `resource-preview-trial-${signal ? 'auto-' : ''}${burst ? 'burst' : trial ? 'adjusted' : 'original'}-${++auditionSerial.current}`, signal)}
      onExport={values=>downloadClip(tuning.key,tuning.resource,values)} canUse={ready&&!busy&&!stale&&props.canInsert!==false&&tuning.base===project}
      onClose={()=>{onStop();setTuning(null);}} onUse={r=>void run(async()=>{await useResource(r,tuning.base);setTuning(null);})}/>}
    {editor&&<ResourceEditor initial={editor.resource} newInstrument={editor.newInstrument} owned={editor.owned} binding={!!bindingType} onClose={()=>{setEditor(null);props.onCloseEdit?.();}} currentAssets={props.currentAssets??project.assets} onUse={r=>useResource(r,editor.base)} onRender={onRender}
      onChooseSource={(midi,onSelect,label)=>setNoteSource({midi,onSelect,label})}
      saveAndBindNote={sourceSelection?.note} onSaved={sourceSelection?r=>useResource(r,editor.base):undefined}
      onPersisted={(r,destination)=>{if(editor.current&&editor.base===latest.current)props.onProjectSaved?.(editor.base,resourceOrigin(r,destination));}}
      onOpen={onOpen?(r,owned,destination)=>{if(editor.base!==latest.current)throw Error('error.scopeChanged');onOpen(resourceProject(r),owned?resourceOrigin(r,destination):undefined);setEditor(null);}:undefined}
      onPreview={onPreview} playback={playback} onStop={onStop}/>}
    {noteSource&&<ResourceManager {...props} selectionOnly={false} editInitial={false} bindingType={undefined} onBind={undefined} initialDefinition={undefined} saveHost={null}
      sourceSelection={{note:noteSource.label??pitchName(noteSource.midi),onSelect:noteSource.onSelect}} onClose={()=>{onStop();setNoteSource(null);}}/>}
    {deleting&&<Dialog open onOpenChange={v=>{if(!v)setDeleting(null);}}><DialogContent><DialogTitle>{t('resources.delete')}</DialogTitle><p>{t('resources.deleteConfirm',deleting.name)}</p><div className="button-group"><Button variant="outline" disabled={busy} onClick={()=>setDeleting(null)}>{t('resources.cancel')}</Button><Button disabled={busy} onClick={()=>void run(async()=>{const owner=deleting.personalVersion?await myVersionLibrary():folderLibrary;await owner.remove(deleting.id,deleting.version,deleting.destination);setDeleting(null);})}>{t('resources.delete')}</Button></div></DialogContent></Dialog>}
    <input hidden ref={file} type="file" accept={RESOURCE_FILE_ACCEPT} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void run(()=>fileImport(f));}}/>
  </div>;
}
