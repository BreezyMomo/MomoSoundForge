import { WorkspaceDialog, StartPanel } from "./studio/WorkspacePanels";
import { rememberEditor, toolForHash, type MusicDirection, type WorkspaceTarget, type WorkspaceTool } from "./studio/workspace";
import { moodOptions } from "./studio/moodScore";
import CrateTools from "./studio/CrateTools";
import { SoundCheck } from "./SoundCheck";
import { RecipeControls } from "./studio/RecipeControls";
import { AddSoundMenu, type AddSoundAction } from './AddSoundMenu';
import { followSourceLength } from './model';
import { createTrack, isNativeEffect } from './createTrack';
import { packProject, readProjectFile } from './resourcePackage';
import { ProjectResourceOrigins, type ResourceOrigin } from './resourceOrigin';
import { prepareProjectSamples } from './prepareSamples';
import { projectDocument } from './model';
import { timeAtPath, timeFromPath, fitPlayerRange, resetPlayerRange, playerDuration, needsSourceTimeline } from "./playerPlayback";
import {
  layerValue,
  withLayerValue,
  type LayerField,
  type LayerValue,
} from "./model";
import { patchLayer, type LayerPatch } from "./model";
import { writePhrase } from './phraseEditing';
import { phraseAtCue, phraseTimes, type PhrasePosition } from "./phraseAudition";
import { auditionExcerpt, editAuditionWindow, listenToTrack, trackInMix, type AuditionWindow } from "./editAudition";
import type { TimeRange } from "./playerPlayback";
import { exportPreviewId, isExportPreview, parameterPreviewId, shouldLoopPlayback } from './playback';
import { setAutoAuditionPreference, useAutoAuditionPreference } from './autoAuditionPreference';
import { AutoAuditionToggle } from './AutoAuditionToggle';
import { useParameterAudition } from './useParameterAudition';
import { exportFilename, packExportPair } from "./exportPair";
import type { EmptyPhraseDraft } from "./phraseBlocks";
import { usePhraseArrangement } from "./PhraseArrangement";
import { PhraseRevisionDialog } from "./PhraseRevisionDialog";
import type { Revision } from "./phraseTakes";
import { PhraseGrid, type TrackPitchView } from "./PhraseGrid";
import { Button, WorkbenchNumberInput } from "@momo/workbench/react";
import { projectTempo, setProjectTempo, barCount } from "./projectTempo";
import { HelpDialog } from "./HelpDialog";
import { SupportDialog } from "./SupportDialog";
import { AITools } from "./AITools";
import { MusicContext } from "./studio/musicExchange";
import { useAIEditor } from "./useAIEditor";
import { ContentReplacementDialog } from "./ContentReplacementDialog";
import { ResourceManager } from "./SoundLibrary";
import { readSavedSound } from "./localSoundStorage";
import { bindDefinition, synthFromPlayer, parseDefinition, type SoundDefinition } from "./soundDefinitions";
import { localContentCandidate } from "./contentReplacement";
import { AUDIO_FILE_ACCEPT } from "./resourceFileImport";
import { resourceFromRecording, resourceProject } from "./soundResources";
import { generateVariants } from "./aiCapabilities";
import { SceneDialog } from "./SceneDialog";
import { levelMatchedClip } from "./scenePreview";
import { renderExport } from "./exportPipeline";
import { flushSync } from "react-dom";
import { VideoReferencePanel } from "./VideoReferencePanel";
import { appendInstrumentNode } from "./instrumentNode";
import { assertRenderBudget } from "./engine";
import type { TrackHeight } from "./trackLayout";
import { TreeTimeline } from "./TreeTimeline";
import { LayerToolbar } from "./LayerToolbar";
import { SoundPolish } from "./SoundPolish";
import {
  groupNodes,
  moveNodes,
  editNode,
  isolatedNode,
  nodeKey,
  normalizeGroups,
  nodeDocument,
  nodeParent,
  type NodeAddress,
} from "./nodeTree";
import { bypassEffects } from "./nodeEffects";
import { beforeSoundPolish, padAudition } from "./polishAudition";

import {
  noteEndSeconds,
  instrumentAssets,
  orderedNotes,
  selectRegion,
  type NoteEvent,
} from "./instruments";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
  AudioLines, FolderClosed, Music2,
  Maximize2,
  Minimize2,
  Film,
  Play,
  Square,
  Undo2,
  Redo2,
  FolderOpen,
  Save,
  Download,
  Plus,
  Upload,
  Volume2,
  X,
  Shuffle,
  Gamepad2,
  Check,
  ChevronRight,
  LoaderCircle,
  Pause,
  SkipBack,
  FilePlus2,
} from "lucide-react";
import { packSelectedVariations } from "./variationPack";
import type { DockWorkspace } from "@momo/workbench/dock";
import { AppearancePreferences } from "./AppearancePreferences";
import { LanguagePreferences } from "./LanguagePreferences";
import { Workbench } from "./Workbench";
import { SoundLibrary } from "./SoundLibrary";
import { Inspector, Range, CommitText } from "./Inspector";
import { Waveform } from "./Waveform";
import { PlayheadTimeline } from "./PlayheadTimeline";
import { BarPosition, LoopOverview, MasterTrack } from "./MixOverview";
import { fromPreset } from "./presets";
import {
  SAMPLE_RATE,
  variationFeatures, type VariationFeature,
  MAX_ASSET_BYTES, DEFAULT_PROJECT_DURATION,
  MAX_SAMPLE_FRAMES,
  clamp,
  encodeSamples,
  makeLayer,
  makeProject,
  parseProject,
  projectForSave,
  uid,
  assertProjectLimits,
  makeComposition,
  reusableInput,
  resolveProjectPath,
  updateProjectAtPath,
  type PlayerInput,
  type Project,
  type RenderResult,
} from "./model";
import { MacroEditor, exposeParameter } from "./AuthoringTools";
import { WaveformTools } from "./WaveformTools";
import { encodeAudio, AUDIO_MIME } from "./encodeAudio";
import { ExportDialog } from "./ExportDialog";
import { reconcileAdvanced, boundControl, resolveControls } from "./advanced";
import { boundedSelection } from "./timeline";
import {
  readExportSettings,
  settingsForExportDialog,
  contentRange,
  type ExportResult,
  audioResult,
  loopDurationSeconds,
  makeLoop,
  seamPreview,
  type ExportSettings,
} from "./exportAudio";
import { AudioPlayer, createRenderer, decodeAudioFile } from "./audio";
import {
  download,
  safeFilename,
  openDraftWriter,
  isEditorDraftId,
} from "./storage";
import { language, t, useLanguage } from "./i18n";
const trackHeightKey = "momo-sound-forge:track-height:v1";
function readTrackHeight(): TrackHeight | undefined {
  try {
    const value = localStorage.getItem(trackHeightKey);
    if (value === "compact" || value === "normal" || value === "detailed") return value;
  } catch { /* Local preferences are optional. */ }
}

function renderErrorKey(error: unknown) {
  const key = error instanceof Error ? error.message : "";
  return ["error.renderBudget", "error.scRuntime", "error.soundFontRuntime", "error.scVersion", "error.scSignal", "error.sampleUnavailable"].includes(key)
    ? key : "error.render";
}

type Variation = { project: Project; result: RenderResult };
const defaultProject = () => makeProject(t("file.untitled"));
function mappedMacroSettings(project: Project) {
  return JSON.stringify((project.controls ?? [])
    .filter(control => control.mappings.length)
    .map(({id, min, max, defaultValue, mappings}) => ({
      id, min, max, mappings, value: project.controlValues?.[id] ?? defaultValue,
    }))
    .sort((a, b) => a.id.localeCompare(b.id)));
}
function draftFailureStatus(error: unknown, fallback = "status.draftUnsaved") {
  if (error instanceof DOMException) {
    switch (error.name) {
      case "VersionError": return "status.draftVersion";
      case "InvalidStateError": return "status.draftClosed";
      case "QuotaExceededError": return "status.draftQuota";
    }
  }
  return fallback;
}
const db = (v: number) => (v > 0 ? (20 * Math.log10(v)).toFixed(1) : "−∞");
export default function App({ initialProject, draftKey = "current", initialPanel, initialOrigin, initialInsert, onSwitch, initialTool, direction, welcome = false, restoreError, offline = false, monitor, setMonitor }: {
  offline?: boolean;
  initialProject?: Project;
  initialOrigin?: ResourceOrigin;
  initialInsert?: {project:Project;kind?:import("./soundResources").ResourceKind};
  onSwitch: (target: WorkspaceTarget, replace?: boolean) => Promise<void>;
  monitor: number;
  setMonitor: (value: number) => void;
  initialTool?: WorkspaceTool;
  direction?: MusicDirection;
  welcome?: boolean;
  restoreError?: boolean;
  draftKey?: string;
  initialPanel?: "notes" | "library";
}) {
  const lang = useLanguage();
  const [replacement, setReplacement] = useState<{
    base: Project;
    address: NodeAddress;
  }>();
  const [librarySaveHost, setLibrarySaveHost] = useState<HTMLDivElement | null>(
    null,
  );
  const draftWriter = useRef<Awaited<ReturnType<typeof openDraftWriter>> | null>(null);
  const pendingInsert = useRef(initialInsert);
  const switchingWork = useRef(false);
  const pendingDraft = useRef<Project | null>(null);
  const [tool,setTool] = useState<WorkspaceTool | undefined>(initialTool);
  const [toolError,setToolError] = useState("");
  const [crateBase,setCrateBase] = useState<Project>();
  const [phraseRevision, setPhraseRevision] = useState<Revision>();
  const [started,setStarted] = useState(!welcome);
  const emptySnapshot = useRef<Project | null>(null);
  const projectTitleInput = useRef<HTMLInputElement>(null);
  const savedSnapshot = useRef<Project | null>(null);
  const downloaded = useRef(new WeakSet<Project>());
  const hasDraft = useRef(false);
  const savingDraft = useRef<{snapshot:Project; promise:Promise<void>} | null>(null);
  const resourceOrigins=useRef(new ProjectResourceOrigins());
  const [history, setHistory] = useState<{
    past: Project[];
    project: Project;
    future: Project[];
  }>(() => ({ past: [], project: nodeDocument(defaultProject()), future: [] }));
  const [editPath, setEditPath] = useState<string[]>([]);
  const [timelinePath, setTimelinePath] = useState<string[]>([]);
  const timelineScope = useMemo(() => resolveProjectPath(history.project, timelinePath), [history.project, timelinePath]);
  const context = useMemo(
    () => resolveProjectPath(history.project, editPath),
    [history.project, editPath],
  );
  const project = context.project,
    current = useRef(project),
    rootCurrent = useRef(history.project),
    pathRef = useRef(context.path);
  current.current = project;
  rootCurrent.current = history.project;
  pathRef.current = context.path;
  const [selectedNote,setSelectedNote]=useState('');
  const [noteInspector, setNoteInspector] = useState<HTMLDivElement | null>(null);
  const [inspectorVisible, setInspectorVisible] = useState(false);
  const trackPitchViews = useRef(new Map<string,TrackPitchView>());
  const [focused, setFocused] = useState(false);
  const [gridLocation, setGridLocation] = useState<{
    key: string; beat: number; revision: number; draft?: EmptyPhraseDraft;
  }>({key: "", beat: 0, revision: 0});
  const rememberPitchView = useCallback((view: TrackPitchView) => {
    trackPitchViews.current.set(gridLocation.key,view);
  }, [gridLocation.key]);

  const [selected, setSelected] = useState("ice-0"),
    [ready, setReady] = useState(false),
    [saveState, setSaveState] = useState("status.loading"),
    [notice, setNotice] = useState<{
      key: string;
      values: unknown[];
    } | null>(null);
  const [rendered, setRendered] = useState<{ project: Project; result: RenderResult } | null>(null);
  const [failure, setFailure] = useState<{ project: Project; key: string }>();
  const renderError = failure?.project === history.project ? failure.key : undefined;
  const [renderAttempt, setRenderAttempt] = useState(0);
  const [rejectedTempo, setRejectedTempo] = useState<number>();
  const [heightPreference, setHeightPreference] = useState(readTrackHeight);
  const [showLoopRange, setShowLoopRange] = useState(false);
  const setTrackHeight = (height: TrackHeight) => {
    setHeightPreference(height);
    try { localStorage.setItem(trackHeightKey, height); } catch { /* Keep this session's choice. */ }
  };
  const [playing, setPlaying] = useState<string | null>(null),
    [pendingPlayback, setPendingPlayback] = useState<string | null>(null),
    [loop, setLoop] = useState(!!direction),
    [progress, setProgress] = useState(0);
  const [cue, setCue] = useState(0);
  const autoAudition = useAutoAuditionPreference();
  const { queue: queueAudition, cancel: cancelAudition } = useParameterAudition();
  const [workAudition, setWorkAudition] = useState<{
    project: Project; signal: AbortSignal; window: AuditionWindow;
  } | null>(null);
  const editPreviewRange = useRef<TimeRange | undefined>(undefined);
  const [originalAudition, setOriginalAudition] = useState(false);
  const compareTarget = nodeKey({ path: context.path, id: selected });
  const [comparison, setComparison] = useState<{ project: Project; target: string; audio: RenderResult }>();
  const comparing = useRef<AbortController | null>(null);
  const [preparingComparison, setPreparingComparison] = useState(false);
  useEffect(() => {
    setOriginalAudition(false);
    setPreparingComparison(false);
    setComparison(undefined);
    return () => {
      comparing.current?.abort();
      comparing.current = null;
    };
  }, [history.project, compareTarget]);
  const [encodingStatus, setEncodingStatus] = useState("");
  const encodedCache = useRef<{
    project: Project;
    settings: string;
    promise: Promise<{
      output: ExportResult;
      bytes: Uint8Array<ArrayBuffer>;
    }>;
  } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [definitionEditor, setDefinitionEditor] = useState<{
    base: Project; path: string[]; id?: string; initial?: SoundDefinition; instrumentId?:string;
    type?: "synth" | "instrument"; editInitial?: boolean;
    phraseRange?: { start: number; end: number };
  }>();
  const [selection, setSelection] = useState<string[]>([]),
    [zoom, setZoom] = useState(1),
    [snap, setSnap] = useState(true),
    [groupScale, setGroupScale] = useState(1);
  const selectionAnchor = useRef<string | null>(null);
  const selectedIds = selection.includes(selected)
    ? selection.filter((id) => project.inputs.some((l) => l.id === id))
    : project.inputs.some((layer) => layer.id === selected)
      ? [selected]
      : [];
  const [exportSettings, setExportSettings] =
    useState<ExportSettings>(readExportSettings);
  const [exportOutput, setExportOutput] = useState<ExportResult | null>(null);
  const [exportPreparing, setExportPreparing] = useState(false);
  const [exportPreparationError, setExportPreparationError] = useState("");
  const exportRenderCache = useRef<{
    project: Project;
    settings: string;
    signal?: AbortSignal;
    promise: Promise<ExportResult>;
  } | null>(null);
  const outputVersion = useRef(0);
  useEffect(() => {
    try {
      localStorage.setItem(
        "soundforge.export.v1",
        JSON.stringify(exportSettings),
      );
    } catch {
      /* Preferences are optional. */
    }
  }, [exportSettings]);
  useEffect(() => {
    setSelection([]);
    selectionAnchor.current = null;
  }, [JSON.stringify(context.path)]);
  useEffect(() => {
    outputVersion.current++;
    setExportOutput(null);
  }, [history.project, exportSettings]);
  const selectLayer = (
    id: string,
    event?: {
      ctrlKey: boolean;
      metaKey: boolean;
      shiftKey: boolean;
    },
  ) => {
    if (event?.shiftKey) {
      const anchor = selectionAnchor.current ?? selected;
      const anchorIndex = project.inputs.findIndex((l) => l.id === anchor),
        b = project.inputs.findIndex((l) => l.id === id);
      const a = anchorIndex < 0 ? b : anchorIndex;
      selectionAnchor.current = project.inputs[a]?.id ?? id;
      setSelection(
        project.inputs
          .slice(Math.min(a, b), Math.max(a, b) + 1)
          .map((l) => l.id),
      );
    } else if (event?.ctrlKey || event?.metaKey) {
      selectionAnchor.current = id;
      const next = selectedIds.includes(id)
        ? selectedIds.filter((x) => x !== id)
        : [...selectedIds, id];
      setSelection(next);
      setSelected(next.includes(id) ? id : (next[0] ?? ""));
      return;
    } else if (event || !selectedIds.includes(id)) {
      setSelection([id]);
      selectionAnchor.current = id;
    }
    setSelected(id);
  };
  const transformLayers = (p: Project, l: PlayerInput, next: LayerPatch) => {
    const ids = selectedIds.includes(l.id) ? selectedIds : [l.id];
    if (
      (Math.abs((next.start ?? l.start) - l.start) > 1e-6 ||
        Math.abs((next.duration ?? l.duration) - l.duration) > 1e-6) &&
      ids.some((id) => boundControl(p, id, "start"))
    )
      return p.inputs;
    return boundedSelection(p.inputs, ids, l, next, p.duration);
  };
  const [variations, setVariationItems] = useState<Variation[]>([]),
    [preserve, setPreserve] = useState<VariationFeature[]>([]),
    [checkedVariants, setCheckedVariants] = useState<number[]>([]),
    [matchLevels, setMatchLevels] = useState(false),
    [scene, setScene] = useState<"work" | "variants" | null>(null),
    [variationBase, setVariationBase] = useState<Project | null>(null),
    [amount, setAmount] = useState(0.35),
    [busy, setBusy] = useState(false),
    [ioBusy, setIoBusy] = useState(false);
  const chosenVariants = useMemo(() => variations.flatMap((v, i) =>
    checkedVariants.includes(i) ? [{ ...v, number: i + 1 }] : []), [variations, checkedVariants]);
  function setVariations(items: Variation[]) {
    setVariationItems(items);
    setCheckedVariants(items.map((_, i) => i));
  }
  useEffect(() => { setScene(null); }, [history.project, variations]);
  const menu = useRef<HTMLDivElement>(null),
    manager = useRef<DockWorkspace | null>(null),
    projectInput = useRef<HTMLInputElement>(null),
    projectAudioInput = useRef<HTMLInputElement>(null),
    sampleInput = useRef<HTMLInputElement>(null),
    compositionInput = useRef<HTMLInputElement>(null);
  const renderer = useRef<ReturnType<typeof createRenderer> | null>(null),
    player = useRef<AudioPlayer | null>(null),
    playToken = useRef(0),
    pendingPlaybackRef = useRef<string | null>(null),
    playbackDuration = useRef(1),
    loopRef = useRef(loop),
    monitorRef = useRef(monitor),
    cueRef = useRef(0),
    activePlaybackRef = useRef<string | null>(null),
    resumeSeekRef = useRef(false),
    scopeEpoch = useRef(0),
    editGroup = useRef({ key: "", time: 0 }),
    alive = useRef(true);
  loopRef.current = loop;
  monitorRef.current = monitor;
  const flash = useCallback(
    (key: string, ...values: unknown[]) => setNotice({ key, values }),
    [],
  );
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5500);
    return () => clearTimeout(timer);
  }, [notice]);
  const updateCue = useCallback((time: number) => {
    const value = Number.isFinite(time)
      ? clamp(time, 0, rootCurrent.current.duration)
      : 0;
    cueRef.current = value;
    setCue(value);
  }, []);
  const stop = useCallback(() => {
    cancelAudition();
    if (activePlaybackRef.current === "main" && player.current)
      updateCue(player.current.position());
    playToken.current++;
    activePlaybackRef.current = null;
    resumeSeekRef.current = false;
    pendingPlaybackRef.current = null;
    player.current?.stop();
    setPendingPlayback(null);
    setPlaying(null);
    setProgress(0);
  }, [cancelAudition, updateCue]);
  const editRoot = useCallback(
    (change: (p: Project) => Project, key = "", origin?:ResourceOrigin|null) => {
      stop();
      const now = Date.now(),
        coalesce =
          key &&
          editGroup.current.key === key &&
          now - editGroup.current.time < 700;
      editGroup.current = { key, time: now };
      setHistory((h) => {
        let next: Project;
        try {
          next = change(h.project);
          if (next !== h.project)
            next = reconcileAdvanced(normalizeGroups(next));
          assertProjectLimits(next);
        } catch (error) {
          queueMicrotask(() =>
            flash(
              error instanceof Error && error.message.startsWith("error.")
                ? error.message
                : "error.project",
            ),
          );
          return h;
        }
        if (next === h.project) return h;
        resourceOrigins.current.inherit(h.project,next,origin);
        return {
          past: coalesce ? h.past : [...h.past, h.project].slice(-50),
          project: next,
          future: [],
        };
      });
    },
    [stop, flash],
  );
  const edit = useCallback(
    (change: (p: Project) => Project, key = "") => {
      const path = [...pathRef.current];
      editRoot(
        (root) => updateProjectAtPath(root, path, change),
        key ? `${JSON.stringify(path)}:${key}` : "",
      );
    },
    [editRoot],
  );
  const undo = useCallback(() => {
    stop();
    editGroup.current = { key: "", time: 0 };
    setHistory((h) =>
      h.past.length
        ? {
            past: h.past.slice(0, -1),
            project: h.past.at(-1)!,
            future: [h.project, ...h.future],
          }
        : h,
    );
  }, [stop]);
  const redo = useCallback(() => {
    stop();
    editGroup.current = { key: "", time: 0 };
    setHistory((h) =>
      h.future.length
        ? {
            past: [...h.past, h.project],
            project: h.future[0],
            future: h.future.slice(1),
          }
        : h,
    );
  }, [stop]);
  function showSidePanel(id: "inspector" | "variants" | "video") {
    if (!manager.current) flushSync(() => setFocused(false));
    const dock = manager.current;
    if (!dock) return;
    if (id === "video" && !dock.has(id)) dock.control([{ action: "preset", preset: id }]);
    else dock.show(id);
  }
  useEffect(() => {
    if (phraseRevision && (phraseRevision.base !== history.project || tool)) setPhraseRevision(undefined);
  }, [phraseRevision, history.project, tool]);
  const ai = useAIEditor({
    project: history.project,
    ready: ready && !tool && !ioBusy && !phraseRevision,
    phraseSelection: () => phrases.revisionRange,
    exportSettings,
    publishVariants: (base, items, path) => {
      stop();
      scopeEpoch.current++;
      setEditPath(path);
      setSelection([]);
      setSelected("");
      setVariations(items);
      setVariationBase(base);
      showSidePanel("variants");
    },
    commit: (expected, next) => {
      if (rootCurrent.current !== expected) throw Error("ai.stale");
      stop();
      editGroup.current = { key: "", time: 0 };
      resourceOrigins.current.inherit(expected,next);
      flushSync(() =>
        setHistory((h) => ({
          past: [...h.past, h.project].slice(-50),
          project: next,
          future: [],
        })),
      );
    },
    undo: () => flushSync(undo),
    redo: () => flushSync(redo),
  });
  const savingPackage = useRef(false);
  const save = useCallback(async () => {
    if(savingPackage.current)return;
    savingPackage.current=true;setIoBusy(true);
    try {
      const snapshot = rootCurrent.current;
      download(
        new Uint8Array(await packProject(snapshot)).buffer,
        `${safeFilename(snapshot.name)}.soundforge`,
        "application/zip",
      );
      downloaded.current.add(snapshot);
      flash("status.saved");
    } catch (error) { flash(error instanceof Error ? error.message : 'error.project'); }
    finally {savingPackage.current=false;setIoBusy(false);}
  }, [flash]);
  const persistDraft = useCallback(async (snapshot:Project) => {
    const writer = draftWriter.current;
    if (savingDraft.current?.snapshot === snapshot) return savingDraft.current.promise;
    if (!savingDraft.current && savedSnapshot.current === snapshot) return;
    if (!writer) throw new DOMException("Draft writer unavailable", "InvalidStateError");
    const previousKey = writer.key;
    const promise = writer.save(snapshot).then(key => {
      if (draftWriter.current !== writer) return;
      hasDraft.current = true;
      savedSnapshot.current = snapshot;
      if (pendingDraft.current === snapshot) pendingDraft.current = null;
      rememberEditor(key, direction);
      if (window.location.hash === "#editor") window.history.replaceState(null, "", "#editor/" + key);
      if (key !== previousKey && window.location.hash === "#editor/" + previousKey) {
        window.history.replaceState(null, "", "#editor/" + key);
        flash("studio.conflictSaved");
      }
    }).finally(() => {
      if (savingDraft.current?.promise === promise) savingDraft.current = null;
    });
    savingDraft.current = {snapshot,promise};
    return promise;
  }, [flash, direction]);
  function browse(next?:WorkspaceTool) {
    stop();
    setNotice(null);
    setToolError("");
    setCrateBase(next==="crate"?rootCurrent.current:undefined);
    setTool(next);
  }
  async function switchTo(target: WorkspaceTarget, replace = false) {
    if (switchingWork.current) return;
    switchingWork.current = true;
    setToolError("");
    setIoBusy(true);
    stop();
    let failure="workspace.unsaved";
    try {
      if (target.key && target.key === draftWriter.current?.key) {
        if (target.insert) insertSound(target.insert.project,target.insert.kind,[]);
        browse();
        return;
      }
      let snapshot: Project;
      do {
        snapshot = rootCurrent.current;
        try { await persistDraft(snapshot); }
        catch (error) { if (!downloaded.current.has(snapshot)) throw error; }
        if (!alive.current) return;
      } while (snapshot !== rootCurrent.current);
      failure="studio.draftError";
      await onSwitch(target, replace);
    } catch (error) {
      if (alive.current) {
        const message = error instanceof Error && error.message.startsWith("error.") ? error.message : failure;
        setToolError(message);
        if (!tool) flash(message);
      }
      throw error;
    } finally {
      switchingWork.current = false;
      if (alive.current) setIoBusy(false);
    }
  }
  const navigateFromHash = useEffectEvent(() => {
    const hash = window.location.hash;
    const key = draftWriter.current?.key ?? draftKey;
    // Keep the current URL valid until saving and destination checks succeed.
    window.history.replaceState(null, "", hasDraft.current ? "#editor/" + key : "#editor");
    if (!ready || ioBusy) return;
    const [view, id] = hash.slice(1).split("/");
    if (view === "editor" && id && id !== key) {
      if (!isEditorDraftId(id)) { flash("studio.draftError"); return; }
      void switchTo({key:id}, true).catch(() => { /* Reported by switchTo. */ });
    } else {
      browse(toolForHash(hash));
    }
  });
  useEffect(() => {
    const navigate = () => navigateFromHash();
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);
  useEffect(() => {
    if (!saveState.startsWith("status.draft")) return;
    const warnIfUnsaved = (event: BeforeUnloadEvent) => {
      if (pendingDraft.current && !downloaded.current.has(pendingDraft.current)) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", warnIfUnsaved);
    return () => window.removeEventListener("beforeunload", warnIfUnsaved);
  }, [saveState]);
  useEffect(() => {
    alive.current = true;
    renderer.current = createRenderer();
    player.current = new AudioPlayer();
    let cancelled = false;
    const flush = () => {
      const snapshot = pendingDraft.current;
      if (snapshot) void persistDraft(snapshot).catch(error => {
        if (!cancelled) setSaveState(draftFailureStatus(error));
      });
    };
    // If reload interrupts conflict resolution, this tab can still resume its own copy.
    const resumeKey = "soundforge.pending-draft-forks";
    const onPageHide = () => {
      const title = projectTitleInput.current;
      if (title && document.activeElement === title) {
        // A refresh can precede the input's normal blur/Enter commit.
        flushSync(() => title.blur());
      }
      flush();
      const writer = draftWriter.current;
      if (!writer?.possibleForks.length) return;
      try { sessionStorage.setItem(resumeKey, JSON.stringify({from:writer.key, forks:writer.possibleForks})); }
      catch { /* Both works remain available in the draft index. */ }
    };
    let possibleForks:string[] = [];
    try {
      const hint = JSON.parse(sessionStorage.getItem(resumeKey) ?? "null");
      if (hint?.from === draftKey && Array.isArray(hint.forks)) possibleForks=hint.forks.filter(isEditorDraftId);
    } catch { /* Resume by URL if tab storage is unavailable. */ }
    const onVisibility = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibility);
    openDraftWriter(draftKey,possibleForks).then(writer => {
      if (cancelled) { writer.close(); return null; }
      draftWriter.current = writer;
      if (writer.key !== draftKey) window.history.replaceState(null,"","#editor/"+writer.key);
      try { sessionStorage.removeItem(resumeKey); } catch { /* Optional tab state. */ }
      return writer.project ?? initialProject;
    })
      .catch(error => {
        if (!initialProject) throw error;
        // Keep a newly created or imported project usable without IndexedDB.
        return initialProject;
      })
      .then((p) => {
        if (cancelled) return;
        if (p) {
          const restored = nodeDocument(p);
          if (draftWriter.current?.project) {
            hasDraft.current = true;
            savedSnapshot.current = restored;
            rememberEditor(draftWriter.current.key,direction);
          }
          if (initialOrigin) resourceOrigins.current.saved(restored, initialOrigin);
          setHistory({ past: [], project: restored, future: [] });
          const first = initialPanel === "notes" ? p.inputs.find(l => l.player.score) ?? p.inputs[0] : p.inputs[0];
          setSelected(first?.id ?? "");
          if (initialPanel === "notes" && first?.player.score)
            setGridLocation({key: nodeKey({path:[], id:first.id}), beat:0, revision:0});
          if (!initialProject) flash(draftWriter.current?.key !== draftKey ? "studio.conflictSaved" : "status.restored");
        } else if (welcome) {
          // A first visit or a preview must not create an empty recent project.
          emptySnapshot.current = savedSnapshot.current = rootCurrent.current;
        } else throw new Error("Missing draft");
        setSaveState(p ? hasDraft.current ? "status.local" : "status.draftUnsaved" : "workspace.noDraft");
        setReady(true);
      })
      .catch(error => {
        if (!cancelled) {
          setSaveState(draftFailureStatus(error, "status.draftRestoreFailed"));
          // Never autosave the empty shell over a damaged draft.
          draftWriter.current?.close();
          draftWriter.current = null;
          pendingInsert.current = undefined;
          hasDraft.current = false;
          window.history.replaceState(null,"","#editor");
          emptySnapshot.current = savedSnapshot.current = rootCurrent.current;
          setStarted(false);
          setReady(true);
        }
      });
    if (initialPanel) manager.current?.show(initialPanel === "notes" ? "editor" : initialPanel);
    return () => {
      cancelled = true;
      alive.current = false;
      playToken.current++;
      cancelAudition();
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibility);
      flush();
      draftWriter.current?.close();
      draftWriter.current = null;
      renderer.current?.dispose();
      player.current?.dispose();
    };
  }, [flash, initialProject, initialOrigin, initialPanel, draftKey, persistDraft, cancelAudition, direction, welcome]);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => {
    if (context.path.length === editPath.length) return;
    stop();
    scopeEpoch.current++;
    setEditPath(context.path);
    updateCue(0);
    setVariations([]);
  }, [context, editPath.length, stop, updateCue]);
  useEffect(() => {
    updateCue(cueRef.current);
  }, [project.duration, updateCue]);
  useEffect(() => {
    if (!ready) return;
    if (!savingDraft.current && savedSnapshot.current === history.project) {
      pendingDraft.current = null;
      return;
    }
    setStarted(true);
    pendingDraft.current = history.project;
    setSaveState("status.saving");
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void persistDraft(history.project).then(() => {
        if (!cancelled) setSaveState("status.local");
      }).catch(error => {
        if (!cancelled) setSaveState(draftFailureStatus(error));
      });
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [history.project, ready, persistDraft]);
  useEffect(() => {
    if (!ready) return;
    setFailure(undefined);
    setRejectedTempo(undefined);
    // Selection only changes which part can be compared, never the main waveform.
    if (rendered?.project === history.project) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await renderer.current!.render(history.project, abort.signal);
        if (!abort.signal.aborted) setRendered({ project: history.project, result });
      } catch (error) {
        if (!abort.signal.aborted) setFailure({ project: history.project, key: renderErrorKey(error) });
      }
    }, history.project.duration > 10 ? 180 : 90);
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [history.project, ready, renderAttempt]);
  useEffect(() => {
    if (selected && !project.inputs.some((l) => l.id === selected))
      setSelected(project.inputs[0]?.id ?? "");
  }, [project, selected]);
  const play = useCallback(
    async (
      input: RenderResult | (() => Promise<RenderResult>),
      id: string,
      replace = false,
      signal?: AbortSignal,
      previewRange?: TimeRange,
    ) => {
      if (signal?.aborted) return;
      if (id !== parameterPreviewId) cancelAudition();
      if (
        !replace &&
        (activePlaybackRef.current === id || pendingPlaybackRef.current === id)
      ) {
        stop();
        return;
      }
      const replaceOffset = replace ? (player.current?.position() ?? 0) : 0;
      const token = ++playToken.current;
      if (activePlaybackRef.current === "main" && player.current)
        updateCue(player.current.position());
      player.current?.stop();
      activePlaybackRef.current = null;
      setPlaying(null);
      setProgress(0);
      pendingPlaybackRef.current = id;
      setPendingPlayback(id);
      let phase: "audio" | "render" = "audio";
      try {
        await player.current!.prepare();
        if (token !== playToken.current || signal?.aborted) return;
        phase = "render";
        const renderedAudio =
          typeof input === "function" ? await input() : input;
        const result = replace
          ? padAudition(
              renderedAudio,
              Math.round(playbackDuration.current * renderedAudio.sampleRate),
            )
          : renderedAudio;
        if (token !== playToken.current || signal?.aborted) return;
        phase = "audio";
        const duration = result.left.length / result.sampleRate;
        const offset = replace
          ? Math.min(
              replaceOffset,
              Math.max(0, duration - 1 / result.sampleRate),
            )
          : id === "main" && cueRef.current < duration - 1 / result.sampleRate
            ? cueRef.current
            : 0;
        const started = await player.current!.play(
          result,
          shouldLoopPlayback(id, loopRef.current),
          monitorRef.current,
          () => {
            if (id === "main") updateCue(duration);
            activePlaybackRef.current = null;
            setPlaying(null);
            setProgress(0);
          },
          () => token === playToken.current && !signal?.aborted,
          offset,
          id === "main" ? rootCurrent.current.loopRegion : undefined,
        );
        if (!started || token !== playToken.current || signal?.aborted) return;
        playbackDuration.current = result.left.length / result.sampleRate;
        activePlaybackRef.current = id;
        editPreviewRange.current = previewRange;
        setPlaying(id);
        const startedAt = player.current!.position();
        setProgress(startedAt / duration);
        if (id === "main") updateCue(startedAt);
      } catch (error) {
        if (token === playToken.current && !signal?.aborted)
          flash(
            error instanceof Error &&
              ["library.builtinLoadError","error.scRuntime","error.soundFontRuntime","error.scVersion","error.scSignal","error.renderBudget","definition.missingDrumPiece"].includes(error.message)
              ? error.message
              : phase === "render"
                ? "error.render"
                : "error.audio",
          );
      } finally {
        if (token === playToken.current) {
          pendingPlaybackRef.current = null;
          setPendingPlayback(null);
        }
      }
    },
    [stop, cancelAudition, flash, updateCue],
  );
  const result = rendered?.project === history.project ? rendered.result : null;
  useEffect(() => {
    if (!workAudition) return;
    const {project: edited, signal, window: excerpt} = workAudition;
    if (!signal.aborted && edited === history.project && !renderError) {
      if (!result) return;
      void play(async () => auditionExcerpt(result, excerpt.audio), parameterPreviewId, false, signal, excerpt.timeline);
    }
    setWorkAudition(null);
  }, [workAudition, history.project, result, renderError, play]);
  function auditionAfterEdit({ address, note, isolated, range }: {
    address?: NodeAddress; note?: NoteEvent; isolated?: boolean; range?: TimeRange;
  } = {}) {
    if (!autoAudition || !ready || ioBusy || !player.current) return;
    // Unlock audio during the actual input gesture; playback waits for the committed edit.
    if (player.current.context?.state !== "running") void player.current.prepare().catch(() => {});
    const previous = history.project;
    queueAudition(signal => {
      const edited = rootCurrent.current;
      if (previous === edited || !edited.inputs.length || !alive.current) return;
      if (address && note) {
        previewNote(address, note, signal);
        return;
      }
      const preview = range ? { audio: range, timeline: range }
        : editAuditionWindow(edited, cueRef.current, address, isolated);
      if (address && isolated) {
        void play(async () => {
          const audio = await renderer.current!.render(isolatedNode(edited, address), signal);
          return auditionExcerpt(audio, preview.audio);
        }, parameterPreviewId, false, signal, preview.timeline);
      } else {
        // The waveform renderer is already producing the edited mix.
        setWorkAudition({ project: edited, signal, window: preview });
      }
    });
  }
  useEffect(() => {
    if (autoAudition) return;
    if (activePlaybackRef.current === parameterPreviewId || pendingPlaybackRef.current === parameterPreviewId) stop();
    else cancelAudition();
  }, [autoAudition, cancelAudition, stop]);
  const beforeAudio = comparison?.project === history.project && comparison.target === compareTarget
    ? comparison.audio : undefined;
  const listeningBefore = !!result && originalAudition && !!beforeAudio;
  const auditionResult = listeningBefore ? beforeAudio : result;
  // Only retain an old waveform when it belongs to the same work and time scale.
  // Stale buffers are never available for playback or export.
  const displayResult = useMemo(() => {
    if (auditionResult || !rendered || rendered.project.duration !== history.project.duration)
      return auditionResult;
    const previousIds = new Set<string>();
    const collect = (nodes: PlayerInput[]) => {
      for (const { id, player } of nodes) {
        previousIds.add(id);
        if (player.mix) collect(player.mix.inputs);
      }
    };
    const sharesNode = (nodes: PlayerInput[]): boolean =>
      nodes.some(({ id, player }) => previousIds.has(id) || !!player.mix && sharesNode(player.mix.inputs));
    collect(rendered.project.inputs);
    return sharesNode(history.project.inputs) ? rendered.result : null;
  }, [auditionResult, rendered, history.project]);
  const phrasePlaybackStart = useRef(0);
  const editPreview = playing === parameterPreviewId ? editPreviewRange.current : undefined;
  const transportCue = editPreview
    ? editPreview.start + progress * (editPreview.end - editPreview.start)
    : playing?.startsWith("phrase-preview-")
      ? phrasePlaybackStart.current + progress * playbackDuration.current : cue;
  const timelineDuration = history.project.duration;
  const region = history.project.loopRegion;
  const loopSeconds = region && loopDurationSeconds(region);
  const layerTimelineDuration = timelineScope.project.duration;
  const layerTimelineCue = timeAtPath(history.project, timelineScope.path, transportCue) ?? -1;
  const selectedScopeCue = timeAtPath(history.project, context.path, cue) ?? 0;
  const comparePolish = async (original: boolean) => {
    if (!result || comparing.current || original === listeningBefore) return;
    let originalMix = beforeAudio;
    if (original && !originalMix) {
      const controller = new AbortController();
      comparing.current = controller;
      setPreparingComparison(true);
      try {
        const before = beforeSoundPolish(history.project, { path: context.path, id: selected });
        const audio = await renderer.current!.render(before, controller.signal);
        if (controller.signal.aborted) return;
        originalMix = padAudition(audio, result.left.length);
        setComparison({ project: history.project, target: compareTarget, audio: originalMix });
      } catch (error) {
        if (!controller.signal.aborted) flash(renderErrorKey(error));
        return;
      } finally {
        if (comparing.current === controller) {
          comparing.current = null;
          setPreparingComparison(false);
        }
      }
    }
    setOriginalAudition(original);
    // Both buffers are ready: replace playback at the current cursor, without changing the project.
    if (
      activePlaybackRef.current === "main" ||
      pendingPlaybackRef.current === "main"
    )
      void play(original ? originalMix! : result, "main", true);
    else if (activePlaybackRef.current?.startsWith("node-")) {
      const address = { path: context.path, id: selected };
      if (activePlaybackRef.current === `node-${nodeKey(address)}`) {
        const isolated = isolatedNode(history.project, address);
        if (original)
          isolated.inputs[0].player.effects = bypassEffects(
            isolated.inputs[0].player.effects,
          );
        void play(
          () => renderer.current!.render(isolated),
          `node-${nodeKey(address)}`,
          true,
        );
      }
    }
  };
  const beginSeek = () => {
    const resume =
      activePlaybackRef.current === "main" ||
      pendingPlaybackRef.current === "main";
    stop();
    resumeSeekRef.current = resume;
  };
  const endSeek = (time: number) => {
    updateCue(time);
    const resume = resumeSeekRef.current;
    resumeSeekRef.current = false;
    if (resume && result && time < timelineDuration)
      void play(auditionResult!, "main");
  };
  const rewind = () => {
    beginSeek();
    updateCue(0);
    endSeek(0);
  };
  const previewLayer = project.inputs.find(
    (layer) =>
      `node-${nodeKey({ path: context.path, id: layer.id })}` ===
      (playing ?? pendingPlayback),
  );
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const p = player.current;
      if (p?.context) {
        const time = p.position();
        setProgress(time / playbackDuration.current);
        if (playing === "main") updateCue(time);
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [playing, updateCue]);
  useEffect(() => {
    player.current?.setVolume(monitor);
  }, [monitor]);
  useEffect(() => {
    if (activePlaybackRef.current === "main" && auditionResult) {
      // Restart at the current position so toggling outside the region also seeks into it.
      void play(auditionResult, "main", true);
      return;
    }
    player.current?.setLoop(shouldLoopPlayback(activePlaybackRef.current, loop));
  }, [loop]);
  const starting = !started && (!ready || history.project === emptySnapshot.current);
  useEffect(() => {
    if (tool) return;
    const listener = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement,
        typing =
          (target instanceof HTMLInputElement && target.type !== 'range') ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement ||
          target.isContentEditable;
      if (
        e.defaultPrevented ||
        target.closest('[role="dialog"], dialog') ||
        document.querySelector("[data-slot=dialog-content][data-open]")
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (ready && !starting && !ioBusy) void save();
        return;
      }
      if (typing) return;
      if (focused && e.key === "Escape") {
        e.preventDefault();
        setFocused(false);
        return;
      }
      if (e.code === "Space") {
        if (target.closest('button, [role="button"], summary')) return;
        e.preventDefault();
        if (playing || pendingPlayback) stop();
        else if (!starting && result) void play(auditionResult!, "main");
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [
    focused,
    tool,
    starting,
    ready,
    ioBusy,
    save,
    result,
    auditionResult,
    play,
    playing,
    pendingPlayback,
    stop,
    undo,
    redo,
  ]);
  const selectedLayer = project.inputs.find((l) => l.id === selected);
  const expandedTrack = selectedLayer?.player.score && gridLocation.key === nodeKey({path:context.path,id:selected}) ? gridLocation.key : "";
  const emptyDraft = expandedTrack && gridLocation.draft?.base === history.project ? gridLocation.draft : undefined;
  useEffect(() => {
    if (gridLocation.draft && !emptyDraft)
      setGridLocation(previous => ({ ...previous, draft: undefined }));
  }, [gridLocation.draft, emptyDraft]);
  const inspectingNote = !!expandedTrack && !!selectedLayer?.player.score?.notes.some(n => n.id === selectedNote);
  const tempo = projectTempo(history.project);
  const arrangement = !!expandedTrack || (tempo !== undefined && history.project.inputs.length > 1);
  const trackHeight = heightPreference ?? (arrangement ? "compact" : "normal");
  function changeTempo(value: number) {
    if (value === tempo) return;
    try {
      const next = setProjectTempo(history.project, value);
      assertRenderBudget(next);
      editRoot(p => p === history.project ? next : p, "work-tempo");
      auditionAfterEdit();
    } catch (error) {
      if (renderErrorKey(error) === "error.renderBudget") setRejectedTempo(value);
      else flash("score.invalid");
    }
  }
  const navigate = (path: string[]) => {
    stop();
    scopeEpoch.current++;
    const target = resolveProjectPath(rootCurrent.current, path);
    const returnSelection = pathRef.current[path.length];
    setEditPath(target.path);
    setTimelinePath(target.path);
    setSelected(returnSelection ?? target.project.inputs[0]?.id ?? "");
    updateCue(0);
    setVariations([]);
    manager.current?.show("editor");
  };
  const enterComposition = (id: string) => {
    const layer = current.current.inputs.find((l) => l.id === id);
    if (layer?.player.type !== "composition" || !layer.player.mix) return;
    stop();
    scopeEpoch.current++;
    setEditPath([...pathRef.current, id]);
    setTimelinePath([...pathRef.current, id]);
    setSelected(layer.player.mix.inputs[0]?.id ?? "");
    updateCue(0);
    setVariations([]);
    manager.current?.show("editor");
  };
  const wrapCurrent = () => {
    try {
      const grouped = groupNodes(
        rootCurrent.current,
        context.path,
        selectedIds,
        t("tree.group"),
      );
      editRoot(() => grouped.root);
      setSelected(grouped.id);
      setSelection([grouped.id]);
    } catch (error) {
      flash(error instanceof Error ? error.message : "error.project");
    }
  };
  const treeSelect = (
    address: NodeAddress,
    event?: {
      ctrlKey: boolean;
      metaKey: boolean;
      shiftKey: boolean;
    },
  ) => {
    setSelectedNote("");
    stop();
    if (JSON.stringify(address.path) === JSON.stringify(context.path))
      selectLayer(address.id, event);
    else {
      stop();
      setEditPath(address.path);
      setSelected(address.id);
      setSelection([address.id]);
    }
  };
  const treeMove = (
    path: string[],
    ids: string[],
    target: string[],
    before?: string,
  ) => {
    try {
      const next = moveNodes(rootCurrent.current, path, ids, target, before);
      editRoot(() => next);
      setEditPath(target);
      setSelected(ids[0]);
      setSelection(ids);
    } catch (error) {
      flash(error instanceof Error ? error.message : "error.project");
    }
  };
  const previewNode = (address: NodeAddress) => {
    const isolated = isolatedNode(rootCurrent.current, address);
    if (
      listeningBefore &&
      nodeKey(address) === nodeKey({ path: context.path, id: selected })
    )
      isolated.inputs[0].player.effects = bypassEffects(isolated.inputs[0].player.effects);
    void play(
      () => renderer.current!.render(isolated),
      `node-${nodeKey(address)}`,
    );
  };
  const previewNote = (address: NodeAddress, note: NoteEvent, signal?: AbortSignal) => {
    const isolated = isolatedNode(rootCurrent.current, address);
    const layer = isolated.inputs[0],
      score = layer.player.score;
    if (!score) return;
    // Resolve with the original ordering so round-robin audition matches the score.
    const counters = new Map<string, number>();
    let region;
    for (const n of orderedNotes(score)) {
      const event = n.id === note.id ? note : n;
      const chosen = selectRegion(
        score.instruments.find((i) => i.id === event.instrumentId),
        event,
        layer.player.noiseSeed,
        counters,
      );
      if (n.id === note.id) {
        region = chosen;
        break;
      }
    }
    const instrument = score.instruments.find(
      (i) => i.id === note.instrumentId,
    );
    if(!score.notes.some(n=>n.id===note.id)) region=selectRegion(instrument,note,layer.player.noiseSeed,new Map());
    if (!region || !instrument) {
      if (!signal) flash("roll.unmapped");
      return;
    }
    const single = { ...note, start: 0 };
    const duration = Math.max(
      0.1,
      noteEndSeconds(single, region, isolated.assets, score.bpm),
    );
    isolated.duration = duration;
    isolated.inputs = [
      {
        ...layer,
        duration, sourceStart: 0, sourceEnd: duration, speed: 1, reverse: false, loop: false,
        player: {
          ...layer.player,
          duration,
          attack: 0,
          release: 0,
          score: {
            ...score,
            instruments: [{ ...instrument, regions: [region] }],
            notes: [single],
          },
        },
      },
    ];
    void play(
      () => renderer.current!.render(isolated, signal),
      signal ? parameterPreviewId : `note-${nodeKey(address)}-${note.id}-${note.expression ? "expressive" : "plain"}`,
      false, signal,
    );
  };
  const saveCurrentSound = async () => {
    if(savingPackage.current)return;
    savingPackage.current=true;setIoBusy(true);
    try {
      const snapshot = (context.path.length
        ? isolatedNode(history.project, {
            path: context.path.slice(0, -1),
            id: context.path.at(-1)!,
          })
        : history.project);
      download(
        new Uint8Array(await packProject(snapshot)).buffer,
        `${safeFilename(snapshot.name)}.soundforge`,
        "application/zip",
      );
      flash("status.componentSaved");
    } catch (error) { flash(error instanceof Error ? error.message : 'error.project'); }
    finally {savingPackage.current=false;setIoBusy(false);}
  };
  async function openLibrarySound(id: string) {
    const next = await readSavedSound(id);
    editRoot(() => nodeDocument(next),"",null);
    scopeEpoch.current++;
    setEditPath([]);
    setTimelinePath([]);
    setSelected(next.inputs[0]?.id ?? "");
    updateCue(0);
    setVariations([]);
    manager.current?.show("editor");
  }
  async function insertLibrarySound(id: string) {
    const target = current.current,
      epoch = scopeEpoch.current,
      child = await readSavedSound(id);
    if (target !== current.current || epoch !== scopeEpoch.current)
      throw Error("error.scopeChanged");
    insertSound(child);
  }
  function addSound(action: AddSoundAction, path: string[]) {
    stop();
    if (action === 'library') {
      setDefinitionEditor({ base: rootCurrent.current, path: [...path] });
      return;
    }
    if (action === 'group') {
      try {
        const next = createTrack(rootCurrent.current, path, action, t('add.groupName'));
        editRoot(() => next.root);
        setEditPath(path); setSelected(next.id); setSelection([next.id]);
        showSidePanel("inspector");
      } catch (error) { flash(error instanceof Error ? error.message : 'error.project'); }
      return;
    }
    flushSync(() => { setEditPath(path); setSelected(''); setSelection([]); });
    if (action === 'audio') sampleInput.current?.click();
    else compositionInput.current?.click();
  }
  function expandTrack(address: NodeAddress, beat = 0, draft?: EmptyPhraseDraft) {
    setSelectedNote("");
    if (timelineScope.path.some((id,i)=>id!==address.path[i])) setTimelinePath(address.path);
    else for (let i=timelineScope.path.length;i<address.path.length;i++) {
      const group = nodeParent(rootCurrent.current,address.path.slice(0,i)).inputs.find(l=>l.id===address.path[i]);
      if (group && needsSourceTimeline(group)) {setTimelinePath(address.path);break;}
    }
    setGridLocation(previous => ({key: nodeKey(address), beat, revision: previous.revision + 1, draft}));
    manager.current?.show("editor");
  }
  function openNoteGrid(address: NodeAddress, beat?: number) {
    treeSelect(address);
    const layer = nodeParent(rootCurrent.current,address.path).inputs.find(l=>l.id===address.id);
    const localTime = timeAtPath(rootCurrent.current,address.path,cue);
    const target = beat ?? (layer && phraseAtCue(layer, localTime)?.start) ?? 0;
    expandTrack(address, Math.max(0, target));
  }
  function chooseNoteVoice(address: NodeAddress, voiceId?: string, editInitial = false, phrase?: PhrasePosition) {
    treeSelect(address);
    const base=rootCurrent.current, parent=nodeParent(base,address.path);
    const layer = parent.inputs.find(l=>l.id===address.id);
    const voices = layer?.player.score?.instruments;
    const preferred = voiceId ?? trackPitchViews.current.get(nodeKey(address))?.voiceId;
    const instrument = voices?.find(i => i.id === preferred) ?? voices?.[0];
    const dependencies=new Set(instrument ? instrumentAssets(instrument) : []);
    const initial=instrument?parseDefinition({schema:'momo.instrument/v1',instrument,assets:Object.fromEntries(Object.entries(parent.assets).filter(([id])=>dependencies.has(id)))}):undefined;
    let phraseRange;
    if (layer?.player.score && instrument && !editInitial) {
      const position = phrase ?? phraseAtCue(layer, timeAtPath(base, address.path, cue), instrument.id);
      if (!phrase && phrases.selectedBlock && nodeKey(address) === compareTarget && voices?.length === 1) {
        const range = workRange(base, phrases.selectedBlock);
        if (range.end - range.start >= 2 / SAMPLE_RATE) phraseRange = range;
      } else if (position) {
        const local = phraseTimes(layer, position);
        const a = timeFromPath(base, address.path, local.start, cue);
        const b = timeFromPath(base, address.path, local.end, cue);
        const start = Math.max(0, Math.min(a, b)), end = Math.min(base.duration, Math.max(a, b));
        if (end - start >= 2 / SAMPLE_RATE) phraseRange = { start, end };
      }
    }
    setDefinitionEditor({base,path:[...address.path],id:address.id,type:'instrument',instrumentId:instrument?.id,initial,editInitial,phraseRange});
  }
  function projectWithBinding(definition: SoundDefinition) {
    if (!definitionEditor?.id || rootCurrent.current !== definitionEditor.base) throw Error("error.scopeChanged");
    const { base, path, id, instrumentId } = definitionEditor;
    const next = updateProjectAtPath(base, path, p => bindDefinition(p, id, definition, instrumentId));
    assertProjectLimits(next);
    return next;
  }
  function insertSound(child: Project,kind?:import('./soundResources').ResourceKind, path = context.path) {
    const parent = nodeParent(rootCurrent.current, path);
    if (parent.inputs.length >= 16) throw Error("error.layers");
    if (
      child.inputs.length === 1 &&
      child.inputs[0].player.type === "instrument" &&
      !child.effects &&
      !child.echo &&
      !child.controls?.length
    ) {
      const layerId = uid();
      const append = (p:Project) => {
        const next=appendInstrumentNode(p,child,layerId,kind === 'instrument' ? projectTempo(rootCurrent.current) ?? 120 : undefined);
        if (kind==='instrument' && !p.inputs.length && p.duration===DEFAULT_PROJECT_DURATION && !p.videoReference && !p.loopRegion)
          next.duration=next.inputs[next.inputs.length - 1].duration;
        return next;
      };
      const updated = updateProjectAtPath(rootCurrent.current, path, append);
      const next = kind === "instrument" && updated.bpm === undefined
        ? { ...updated, bpm: projectTempo(updated) ?? 120 } : updated;
      assertProjectLimits(next);
      editRoot(() => next);
      setEditPath(path);
      setSelected(layerId); setSelection([layerId]); setSelectedNote('');
      if(kind==='sound')manager.current?.show('editor');else expandTrack({path,id:layerId});
      return;
    }
    const { input: layer, assets } = reusableInput(nodeDocument(child));
    const effect = kind==='synth' || kind==='recording' || isNativeEffect(layer.player.type);
    const append = (p: Project) => ({
        ...p,
        assets: { ...p.assets, ...assets },
        duration: effect && !p.inputs.length && p.duration === DEFAULT_PROJECT_DURATION && !p.videoReference && !p.loopRegion
          ? layer.duration : Math.max(p.duration, layer.duration),
        inputs: [...p.inputs, layer],
      });
    const next = updateProjectAtPath(rootCurrent.current, path, append);
    assertProjectLimits(next);
    editRoot(() => next);
    setEditPath(path); setSelected(layer.id); setSelection([layer.id]); setSelectedNote("");
    if (effect) setGridLocation(previous => ({...previous, key:""}));
    if (effect) showSidePanel("inspector");
    else manager.current?.show("editor");
    flash("status.compositionImported", child.name);
  }
  useEffect(() => {
    if (!ready || !pendingInsert.current) return;
    const sound = pendingInsert.current;
    pendingInsert.current = undefined;
    try { insertSound(sound.project, sound.kind, []); }
    catch (e) { flash(e instanceof Error ? e.message : "resources.error"); }
  }, [ready]);
  const changeLayer = (key: LayerField, value: LayerValue, controlKey?: string) => {
    if (!selectedLayer || boundControl(project, selected, key)) return;
    const previous = layerValue(selectedLayer, key);
    if (Object.is(previous, value) || ((key === "impact" || key === "foley") && JSON.stringify(previous) === JSON.stringify(value))) return;
    edit(
      (p) => {
        const before = p.inputs.find(l => l.id === selected);
        if (!before || boundControl(p, before.id, key)) return p;
        const after = withLayerValue(before, key, value);
        const lengthChanged = (key === "foley" && before.duration !== after.duration) || key === "rodSwing.speedMps" || (key === "generatorDuration" &&
          before.player.synth?.scProgram?.voice === "authored-v1" && before.player.synth.scProgram.controls?.some(c => c.bind === "duration"));
        const duration = lengthChanged ? followSourceLength(p, before, after) : p.duration;
        return {...p, duration, inputs: p.inputs.map(l => l === before ? after : l)};
      },
      controlKey ? `${selected}:${key}:${controlKey}` : `${selected}:${key}`,
    );
    if (key !== "name" && key !== "locked")
      auditionAfterEdit({
        address: { path: context.path, id: selected },
        isolated: controlKey !== "track-gain" && !["start", "gain", "pan", "muted", "solo"].includes(key),
      });
  };
  const changeProject = (
    key: "duration" | "master" | "echo" | "seed",
    value: number,
  ) => {
    if (project[key] === value) return;
    edit((p) => ({ ...p, [key]: value }), key);
    auditionAfterEdit();
  };
  const setPreset = (id: string) => {
    const next = nodeDocument(
      fromPreset(id, t(`preset.${id}`), (key) => t(`layer.${key}`)),
    );
    editRoot(() => nodeDocument(next),"",null);
    scopeEpoch.current++;
    setEditPath([]);
    setTimelinePath([]);
    setVariations([]);
    setSelection([]);
    updateCue(0);
    setSelected(next.inputs[0].id);
    manager.current?.show("editor");
  };
  const addSynth = () => {
    if (project.inputs.length >= 16) {
      flash("error.layers");
      return;
    }
    const l = makeLayer({ name: t("layer.new") });
    edit((p) => ({ ...p, inputs: [...p.inputs, l] }));
    setSelected(l.id);
    showSidePanel("inspector");
  };
  const duplicate = () => {
    const inputs = resolveControls(project).inputs.filter((l) =>
      selectedIds.includes(l.id),
    );
    if (!inputs.length || project.inputs.length + inputs.length > 16) {
      flash("error.layers");
      return;
    }
    const copies = inputs.map((l) => ({
      ...structuredClone(l),
      id: uid(),
      name: `${l.name} ${t("layer.copy")}`.slice(0, 120),
    }));
    edit((p) => ({ ...p, inputs: [...p.inputs, ...copies] }));
    setSelection(copies.map((l) => l.id));
    setSelected(copies[0].id);
  };
  const removeLayers = (ids: string[]) => {
    if (!project.inputs.some((layer) => ids.includes(layer.id))) return;
    edit((p) => ({
      ...p,
      inputs: p.inputs.filter((layer) => !ids.includes(layer.id)),
    }));
    setSelection([]);
    setSelected("");
    selectionAnchor.current = null;
  };
  const removeNode = (address: NodeAddress) => {
    editRoot((root) => {
      const next = structuredClone(root),
        parent = nodeParent(next, address.path);
      parent.inputs = parent.inputs.filter((layer) => layer.id !== address.id);
      return next;
    });
    const removesContext = [...address.path, address.id].every(
      (id, index) => context.path[index] === id,
    );
    if (removesContext) {
      scopeEpoch.current++;
      setEditPath(address.path);
      setSelection([]);
      setSelected("");
      selectionAnchor.current = null;
    } else if (JSON.stringify(address.path) === JSON.stringify(context.path)) {
      const remaining = selectedIds.filter((id) => id !== address.id);
      setSelection(remaining);
      if (selected === address.id) setSelected(remaining[0] ?? "");
      if (selectionAnchor.current === address.id)
        selectionAnchor.current = null;
    }
  };
  function openExport() {
    setExportSettings(previous => settingsForExportDialog(previous, history.project, loop));
    setExportOpen(true);
  }
  function finalOutput(
    p: Project,
    settings = exportSettings,
    signal?: AbortSignal,
  ): Promise<ExportResult> {
    const key = JSON.stringify(settings),
      cached = exportRenderCache.current;
    if (
      cached?.project === p &&
      cached.settings === key &&
      !cached.signal?.aborted
    )
      return cached.promise;
    const promise = renderExport(p, settings, (project) =>
      rendered?.project === project ? Promise.resolve(rendered.result) : renderer.current!.render(project, signal),
    );
    exportRenderCache.current = { project: p, settings: key, signal, promise };
    promise.catch(() => {
      if (exportRenderCache.current?.promise === promise)
        exportRenderCache.current = null;
    });
    return promise;
  }
  useEffect(() => {
    if (!exportOpen) return;
    const controller = new AbortController();
    setExportPreparing(true);
    setExportPreparationError("");
    setExportOutput(null);
    void finalOutput(history.project, exportSettings, controller.signal)
      .then((output) => {
        if (!controller.signal.aborted) setExportOutput(output);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setExportPreparationError(
            error instanceof Error && error.message === "error.renderBudget"
              ? error.message
              : "error.render",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setExportPreparing(false);
      });
    return () => controller.abort();
  }, [exportOpen, history.project, exportSettings]);
  async function encodedOutput(p: Project, settings = exportSettings) {
    const key = JSON.stringify(settings),
      cached = encodedCache.current;
    if (cached?.project === p && cached.settings === key) return cached.promise;
    const promise = (async () => {
      try {
        const output = await finalOutput(p, settings);
        const bytes = await encodeAudio(output, settings, setEncodingStatus);
        return { output, bytes };
      } finally {
        setEncodingStatus("");
      }
    })();
    encodedCache.current = { project: p, settings: key, promise };
    promise.catch(() => {
      if (encodedCache.current?.promise === promise)
        encodedCache.current = null;
    });
    return promise;
  }
  async function exportCurrent() {
    setIoBusy(true);
    const version = outputVersion.current;
    try {
      const { output, bytes } = await encodedOutput(history.project);
      if (version === outputVersion.current) setExportOutput(output);
      download(
        bytes,
        exportFilename(history.project, exportSettings),
        AUDIO_MIME[exportSettings.format],
      );
      flash("status.exported", exportSettings.format.toUpperCase());
    } catch {
      flash("error.encode");
    } finally {
      setIoBusy(false);
    }
  }
  async function exportPair() {
    if (ioBusy || !history.project.loopRegion) return;
    setIoBusy(true);
    try {
      const { bytes, filename } = await packExportPair(history.project, exportSettings, encodedOutput);
      download(bytes, filename, "application/zip");
      flash("status.exportedPair");
    } catch (error) {
      flash(error instanceof Error && error.message === "error.renderBudget" ? error.message : "error.encode");
    } finally {
      setIoBusy(false);
    }
  }
  const auditionExport = () => {
    const version = outputVersion.current;
    void play(async () => {
      const { output, bytes } = await encodedOutput(history.project);
      let preview: ExportResult = output;
      if (exportSettings.format !== "wav") {
        const decoded = await player.current!.decode(
          new Uint8Array(bytes).buffer,
        );
        preview = audioResult(
          new Float32Array(decoded.getChannelData(0)),
          new Float32Array(
            decoded.getChannelData(decoded.numberOfChannels > 1 ? 1 : 0),
          ),
          decoded.sampleRate,
        );
        preview.exportInfo = output.exportInfo;
        preview.tailLimited = output.tailLimited;
        preview.sourcePeak = output.sourcePeak;
        preview.gainReduction = output.gainReduction;
      }
      if (version === outputVersion.current) setExportOutput(preview);
      return preview;
    }, exportPreviewId(exportSettings.loopOnly && !!history.project.loopRegion));
  };
  const auditionLoop = (seam = false) => {
    const id = seam ? "loop-seam" : "loop-region";
    if (playing === id || pendingPlayback === id) return stop();
    if (!auditionResult || !history.project.loopRegion) return;
    const audio = makeLoop(auditionResult, history.project.loopRegion);
    void play(seam ? seamPreview(audio) : audio, id);
  };
  async function openProject(file?: File) {
    if (!file) return;
    setIoBusy(true);
    try {
      const next = nodeDocument(await readProjectFile(file));
      await openResourceProject(next);
    } catch (e) {
      flash(
        e instanceof Error && e.message === "error.fileSize"
          ? e.message
          : "error.project",
      );
    } finally {
      setIoBusy(false);
    }
  }
  async function importComposition(file?: File) {
    if (!file) return;
    setIoBusy(true);
    const path = [...pathRef.current];
    try {
      const child = await readProjectFile(file);
      if (JSON.stringify(path) !== JSON.stringify(pathRef.current))
        throw Error("error.scopeChanged");
      if (current.current.inputs.length >= 16) throw Error("error.layers");
      const { input: layer, assets } = reusableInput(child);
      const append = (p: Project) => ({
        ...p,
        assets: { ...p.assets, ...assets },
        duration: Math.max(p.duration, layer.duration),
        inputs: [...p.inputs, layer],
      });
      assertProjectLimits(
        updateProjectAtPath(rootCurrent.current, path, append),
      );
      edit(append);
      setSelected(layer.id);
      manager.current?.show("editor");
      flash("status.compositionImported", child.name);
    } catch (error) {
      flash(
        error instanceof Error && error.message.startsWith("error.")
          ? error.message
          : "error.project",
      );
    } finally {
      setIoBusy(false);
    }
  }
  async function importSample(file?: File) {
    if (!file) return;
    if (current.current.inputs.length >= 16) {
      flash("error.layers");
      return;
    }
    setIoBusy(true);
    const importPath = [...pathRef.current];
    try {
      if (file.size > 24 * 1024 * 1024) throw Error("error.fileSize");
      const data = await file.arrayBuffer(),
        buffer = await player.current!.decode(data);
      if (
        buffer.length > MAX_SAMPLE_FRAMES ||
        buffer.length * Math.min(2, buffer.numberOfChannels) * 4 >
          MAX_ASSET_BYTES
      )
        throw Error("error.budget");
      if (JSON.stringify(importPath) !== JSON.stringify(pathRef.current))
        throw Error("error.scopeChanged");
      const id = uid(),
        channels = Array.from(
          { length: Math.min(2, buffer.numberOfChannels) },
          (_, i) => encodeSamples(buffer.getChannelData(i)),
        ),
        asset = {
          id,
          name: file.name.slice(0, 120) || "sample",
          sampleRate: buffer.sampleRate,
          channels,
        };
      if (current.current.inputs.length >= 16) throw Error("error.layers");
      const p = current.current,
        total =
          Object.values(projectForSave(p).assets).reduce(
            (sum, a) =>
              sum + a.channels.reduce((s, c) => s + c.length * 0.75, 0),
            0,
          ) + channels.reduce((s, c) => s + c.length * 0.75, 0);
      if (total > MAX_ASSET_BYTES) throw Error("error.budget");
      const layer = makeLayer({
        name:
          file.name.replace(/\.[^.]+$/, "").slice(0, 120) || t("editor.sample"),
        type: "sample",
        assetId: id,
        frequency: 440,
        endFrequency: 440,
        duration: Math.max(0.01, buffer.duration),
        gain: 0.8,
        decay: 0,
        release: 0.02,
        attack: 0.002,
      });
      const append = (p: Project) => ({
        ...p,
        duration: Math.max(p.duration, buffer.duration + 0.05),
        assets: { ...projectForSave(p).assets, [id]: asset },
        inputs: [...p.inputs, layer],
      });
      assertProjectLimits(
        updateProjectAtPath(rootCurrent.current, importPath, append),
      );
      edit(append);
      setSelected(layer.id);
      manager.current?.show("editor");
      flash("status.imported", file.name);
    } catch (e) {
      flash(
        e instanceof Error && e.message.startsWith("error.")
          ? e.message
          : "error.sample",
      );
    } finally {
      setIoBusy(false);
    }
  }
  function decodeLocalAudio(file: File) { return decodeAudioFile(player.current!,file); }
  async function importReplacement(file: File) {
    const {asset, duration} = await decodeLocalAudio(file);
    return localContentCandidate(asset, Math.max(0.01, duration));
  }
  async function generate() {
    if (!renderer.current || busy) return;
    ai.invalidateVariants();
    stop();
    setBusy(true);
    const base = current.current,
      items: Variation[] = [];
    const epoch = scopeEpoch.current;
    try {
      for (const next of generateVariants(base, { amount, preserve })) {
        items.push({
          project: next,
          result: await renderer.current.render(next),
        });
      }
      if (alive.current && epoch === scopeEpoch.current) {
        ai.invalidateVariants();
        setVariations(items);
        setVariationBase(base);
      }
    } catch {
      flash("error.render");
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function exportPack() {
    setIoBusy(true);
    try {
      const blob = await packSelectedVariations(chosenVariants, exportSettings, encodedOutput);
      download(
        blob,
        `${safeFilename(variationBase?.name ?? "sound")}-variations.zip`,
        "application/zip",
      );
      flash("status.pack");
    } catch {
      flash("status.error");
    } finally {
      setIoBusy(false);
    }
  }
  const fullContent = useMemo(() => result ? contentRange(history.project, result) : undefined, [history.project, result]);
  const fullContentEnd = fullContent?.tailEnd ?? history.project.duration;
  const extendedDuration = Math.max(
    0.1,
    Math.ceil(fullContentEnd * 1000) / 1000,
  );
  const truncated =
    !!result &&
    fullContentEnd > history.project.duration + 1 / result.sampleRate;
  const waveStatus = t(renderError ? displayResult ? "editor.lastWaveform" : "editor.renderStopped" : "tree.waveUpdating");
  const compareName = project.inputs.find((l) => l.id === selected)?.name ?? "";
  async function openResourceProject(project: Project, origin?: ResourceOrigin) {
    await switchTo({project,origin}).catch(()=>{ /* switchTo reports save failures. */ });
  }
  async function startFromAudio(file: File) {
    const base = rootCurrent.current, epoch = scopeEpoch.current;
    setIoBusy(true);
    try {
      const {asset} = await decodeLocalAudio(file);
      if (!alive.current) return;
      if (base !== rootCurrent.current || epoch !== scopeEpoch.current) throw Error("error.scopeChanged");
      await openResourceProject(resourceProject(resourceFromRecording(asset)));
    } catch (error) {
      if (alive.current) flash(error instanceof Error && error.message.startsWith("error.") ? error.message : "error.sample");
    } finally {
      if (alive.current) setIoBusy(false);
    }
  }
  const resourceProps = {
    project: history.project, targetName: project.name, ready: ready && !ioBusy, playback: playing ?? pendingPlayback, pendingPlayback,
    canInsert: project.inputs.length < 16,
    currentAssets: project.assets,
    onInsert: insertSound, onOpen: openResourceProject,
    origin: resourceOrigins.current.get(history.project),
    onProjectSaved:(p:Project,origin:ResourceOrigin)=>{resourceOrigins.current.saved(p,origin);setHistory(h=>({...h}));},
    onPreview: (p: Project, key: string) => { void play(() => renderer.current!.render(p), key); },
    onPrepareAudition: () => { void player.current?.prepare().catch(() => {}); },
    onAudition:(getAudio:()=>Promise<RenderResult>,key:string,signal?:AbortSignal)=>{void play(getAudio,key,false,signal);},
    onStop: stop, onRender: (p: Project) => renderer.current!.render(p),
    onImportAudio: async (file: File) => (await decodeLocalAudio(file)).asset,
  };
  const library = <SoundLibrary {...resourceProps} saveHost={librarySaveHost}/>;
  const blockPreviewId = "phrase-preview-block";
  const previewingBlock = playing === blockPreviewId || pendingPlayback === blockPreviewId;
  const autoPreviewing = playing === parameterPreviewId || pendingPlayback === parameterPreviewId || previewingBlock;
  const playLabel = t(playing === "main" ? "action.pause" : autoPreviewing || pendingPlayback === "main" ? "action.stop" : "music.playWork");
  const timelineTempo = projectTempo(timelineScope.project);
  const workTime = (root: Project, seconds: number) =>
    clamp(timeFromPath(root, timelineScope.path, seconds, cue), 0, root.duration);
  function workRange(root: Project, range: TimeRange) {
    const a = workTime(root, range.start), b = workTime(root, range.end);
    return { start: Math.min(a, b), end: Math.max(a, b) };
  }
  const phrases = usePhraseArrangement({
    root: history.project, scope: timelineScope.project, viewPath: timelineScope.path, bpm: timelineTempo,
    selectedKey: selectedIds.length === 1 ? compareTarget : undefined,
    expanded: !!expandedTrack, playing: previewingBlock, ready: !!auditionResult,
    onMode: () => {
      stop();
      setSelectedNote("");
      setGridLocation(previous => ({ ...previous, key: "" }));
    },
    onStop: stop, onOpenNotes: openNoteGrid, onIssue: flash,
    onRevise: (range, span, bars) => {
      if (ioBusy || !ready) return;
      const playback = workRange(history.project, span);
      if (playback.end - playback.start < 2 / SAMPLE_RATE) return flash("phrases.unavailable");
      stop();
      setPhraseRevision({ base: history.project, range, playback, bars });
    },
    onOpenEmpty: (address, draft, start) => {
      treeSelect(address);
      updateCue(workTime(draft.base, start));
      expandTrack(address, draft.beat, draft);
    },
    onSeek: seconds => updateCue(workTime(history.project, seconds)),
    onPlay: block => {
      if (!auditionResult) return;
      if (previewingBlock) return stop();
      const range = workRange(history.project, block);
      if (range.end - range.start < 2 / SAMPLE_RATE) return flash("phrases.unavailable");
      phrasePlaybackStart.current = range.start;
      void play(auditionExcerpt(auditionResult, range), blockPreviewId);
    },
    onCommit: (next, target) => {
      assertProjectLimits(next);
      assertRenderBudget(next);
      const range = workRange(next, target);
      editRoot(root => root === history.project ? next : root);
      if (range.end - range.start >= 2 / SAMPLE_RATE) auditionAfterEdit({ range });
      if (next.loopRegion && (range.start >= next.loopRegion.end - next.loopRegion.crossfade || range.end <= next.loopRegion.start))
        flash("phrases.later");
    },
  });
  const emptyWork = !history.project.inputs.length;
  const inlineArrangement = !timelineScope.path.length;
  const loopOverview = !!region && showLoopRange;
  // A local group can have a different time basis from the root mix.
  const alignMix = !emptyWork && !loopOverview && !timelineScope.path.length;
  const waveformHelp = !auditionResult ? waveStatus : listeningBefore ? t("tree.waveBefore", compareName) : t("tree.waveAfter");
  const trackTitle = (
    <div className="layer-title-status">
      <h2>{timelineScope.path.length
        ? t("player.localTimeline", timelineScope.breadcrumbs[timelineScope.breadcrumbs.length - 1].name)
        : t(arrangement ? "editor.arrangement" : "tree.title")}</h2>
      {arrangement && <span className="track-count">{t("editor.trackCount", timelineScope.project.inputs.length)}</span>}
      <span className="field-help" role="status" title={waveformHelp}>
        {!auditionResult ? waveStatus : t(listeningBefore ? "tree.waveBeforeShort" : "tree.waveAfterShort")}
      </span>
    </div>
  );
  const focusToggle = (
    <Button variant={focused ? "secondary" : "outline"} size="sm" className="focus-toggle"
      title={t(focused ? "layout.exitFocusHint" : "layout.enterFocusHint")}
      aria-label={t(focused ? "layout.exitFocus" : "layout.arrangeFocus")}
      aria-pressed={focused} onClick={() => setFocused(value => !value)}>
      {focused ? <Minimize2 size={15}/> : <Maximize2 size={15}/>}
      <span>{t(focused ? "layout.exitFocus" : "layout.arrangeFocus")}</span>
    </Button>
  );
  const addMenu = (
    <AddSoundMenu disabled={ioBusy || !ready || timelineScope.project.inputs.length >= 16}
      onAdd={action => addSound(action, timelineScope.path)} />
  );
  const renderReview = useCallback((p:Project, signal:AbortSignal)=>renderer.current!.render(p, signal),[]);
  const workspaceActions = {
    busy:ioBusy || !ready,
    browse,
    start:switchTo,
    open:()=>{ browse(); projectInput.current?.click(); },
    importAudio:()=>{ browse(); projectAudioInput.current?.click(); },
    playing:playing ?? pendingPlayback,
    preview:(p:Project,key:string)=>void play(()=>renderer.current!.render(p),key),
  };
  const mood = !starting && direction && moodOptions.find(m=>m.id===direction.moodId);
  const directionName = mood && direction ? t("workspace.direction",t(mood.nameKey),direction.source === "ai" ? "AI" : direction.variation?"B":"A") : "";
  const mixLabel = editPreview
    ? t("editor.previewRange", Math.min(editPreview.start, editPreview.end).toFixed(2), Math.max(editPreview.start, editPreview.end).toFixed(2))
    : t(alignMix ? "track.master" : "editor.mix");
  const peakLabel = auditionResult
    ? `${t("editor.peak")} ${db(auditionResult.peak)} dBFS`
    : t(renderError ? "editor.renderStopped" : "editor.rendering");
  const mixTitle = listeningBefore ? `${mixLabel} · ${t("polish.original")}` : mixLabel;
  const changeLoopBounds = (next: TimeRange) => editRoot(p => p.loopRegion ? {
    ...p,
    loopRegion: {
      ...p.loopRegion, ...next,
      crossfade: Math.min(p.loopRegion.crossfade, (next.end - next.start) / 2),
    },
  } : p);
  const mixTimeline = (
    <PlayheadTimeline
      inTrack={alignMix}
      duration={timelineDuration}
      bpm={tempo}
      barSnap={snap && tempo !== undefined}
      loopRegion={region}
      position={transportCue}
      left={displayResult?.left}
      right={displayResult?.right}
      disabled={!auditionResult}
      version={history.project}
      onLoopBegin={stop}
      onLoopChange={changeLoopBounds}
      onSeekStart={beginSeek}
      onSeek={updateCue}
      onSeekEnd={endSeek}
    />
  );
  const editor = starting ? <StartPanel embedded actions={workspaceActions}/> : (
    <div className={`editor-content${inlineArrangement || arrangement ? " arrangement" : ""}${expandedTrack ? " note-focus" : ""}${emptyWork ? " empty-work" : ""}`}>
      {timelineScope.path.length > 0 && (
        <div className="composition-navigation">
          <nav aria-label={t("composition.breadcrumbs")}>
            {timelineScope.breadcrumbs.map((item, index) => (
              <span key={index}>
                {index > 0 && <ChevronRight size={13} />}{" "}
                {index === timelineScope.breadcrumbs.length - 1 ? (
                  <span aria-current="page">{item.name}</span>
                ) : (
                  <button
                    className="text-button"
                    aria-label={
                      index === 0
                        ? t("composition.backRoot")
                        : t("composition.backTo", item.name)
                    }
                    onClick={() => navigate(item.path)}
                  >
                    {item.name}
                  </button>
                )}
              </span>
            ))}
          </nav>
          <button className="text-button" onClick={saveCurrentSound}>
            <Save size={14} />
            {t("composition.saveCurrent")}
          </button>
        </div>
      )}
      <div className="project-heading">
        <div className="project-identity">
          <span className="eyebrow">
            Momo Sound Forge <span className="version">/ 0.1</span>
          </span>
          <h1>
            <CommitText
              className="project-name"
              inputRef={projectTitleInput}
              value={history.project.name}
              label={t("editor.name")}
              onCommit={(v) => editRoot((p) => ({ ...p, name: v }))}
            />
          </h1>
          {inlineArrangement && !emptyWork && trackTitle}
        </div>
        <div className="project-actions">
          <span className="format-label">
            {t(
              "pro.format",
              exportSettings.sampleRate / 1000,
              t(exportSettings.mono ? "pro.mono" : "pro.stereo"),
              exportSettings.format.toUpperCase(),
            )}
          </span>
          <div className="project-action-buttons">
            {!focused && !expandedTrack && focusToggle}
            {!emptyWork && <SoundCheck project={history.project} result={result}
              previous={history.past.at(-1)} playing={playing ?? pendingPlayback}
              render={renderReview} play={play} stop={stop}/>}
            <Button
              variant="outline"
              aria-label={t("video.title")}
              title={t("video.title")}
              onClick={() => showSidePanel("video")}
            >
              <Film size={15} aria-hidden="true" /><span>{t("video.title")}</span>
            </Button>
            <div ref={setLibrarySaveHost} />
          </div>
        </div>
      </div>
      {!timelineScope.path.length && <RecipeControls project={history.project}
        onChange={next=>{editRoot(p=>p===history.project?next:p);auditionAfterEdit();}}/>}
      {!timelineScope.path.length && <CrateTools project={history.project}
        onChange={next=>{editRoot(p=>p===history.project?next:p);auditionAfterEdit();}}
        onAudition={result?()=>void play(result,"crate-audition"):undefined} onMore={()=>browse("crate")}/>}
      <div className="transport" role="group" aria-label={t("music.workPlayback")}>
        <button
          className="icon-button rewind-button"
          aria-label={t("action.rewind")}
          title={t("action.rewind")}
          disabled={!ready}
          onClick={rewind}
        >
          <SkipBack size={16} />
        </button>
        <button
          className="primary play-button momo-button"
          title={playLabel}
          aria-label={playLabel}
          data-variant="primary"
          disabled={(emptyWork || !auditionResult) && !autoPreviewing && playing !== "main" && pendingPlayback !== "main"}
          onClick={() => {
            if (autoPreviewing || playing === "main" || pendingPlayback === "main") stop();
            else if (auditionResult) void play(auditionResult, "main");
          }}
        >
          {playing === "main" ? <Pause size={16} fill="currentColor" />
            : autoPreviewing || pendingPlayback === "main" ? <Square size={16} fill="currentColor" />
            : <Play size={16} fill="currentColor" />}
        </button>
        <span className="time-readout">
          {(previewLayer ? progress * playbackDuration.current : transportCue).toFixed(3)}
          <span> / {timelineDuration.toFixed(2)} s</span>
        </span>
        {loopSeconds !== undefined ? (
          <div className="version-switch" role="group" aria-label={t("transport.version")}>
            {[true, false].map(value => {
              const seconds = Number((value ? loopSeconds : timelineDuration).toFixed(3));
              const label = t(value ? "transport.loopVersion" : "transport.fullVersion", seconds);
              return <Button key={String(value)} size="sm" variant={loop === value ? "secondary" : "ghost"}
                aria-pressed={loop === value} title={t(value ? "transport.loopHint" : "transport.fullHint", seconds)}
                onClick={() => {
                  if (loop === value) return;
                  if (playing !== "main" && pendingPlayback !== "main") stop();
                  setLoop(value);
                }}>{label}</Button>;
            })}
          </div>
        ) : (
          <label className="check-field">
            <input type="checkbox" checked={loop} onChange={e => setLoop(e.target.checked)} />
            {t("editor.loop")}
          </label>
        )}
        {tempo !== undefined && <label className="work-tempo">
          <span title={t("music.tempo")}><Music2 size={14} aria-hidden="true"/><small>BPM</small></span>
          <WorkbenchNumberInput key={rejectedTempo} className="work-tempo-value" label={t("music.tempo")} value={tempo} min={20} max={300} step={1}
            onValueCommit={changeTempo} />
          {!history.project.loopRegion && <small>{t("music.bars", barCount(history.project.duration, tempo))}</small>}
        </label>}
        {tempo && !emptyWork && <BarPosition tempo={tempo} duration={timelineDuration} position={transportCue}
          onSeek={time => { beginSeek(); endSeek(time); }} />}
        <span className="transport-spacer" />
        <Button variant="ghost" size="icon-sm" title={t("scene.title")} aria-label={t("scene.title")}
          aria-haspopup="dialog" disabled={emptyWork || !result || busy || ioBusy}
          onClick={() => { stop(); setScene("work"); }}>
          <Gamepad2 aria-hidden="true" />
        </Button>
        <AutoAuditionToggle enabled={autoAudition} onChange={setAutoAuditionPreference} />
        <label className="monitor" title={t("editor.gain")}>
          <Volume2 size={15} />
          <input
            type="range"
            min="0"
            max="1"
            step=".01"
            value={monitor}
            aria-label={t("editor.gain")}
            onChange={(e) => setMonitor(e.target.valueAsNumber)}
          />
        </label>
      </div>
      {rejectedTempo !== undefined && <div className="render-notice" role="alert">
        <span>{t("music.tempoBudget", rejectedTempo, tempo)}</span>
        <Button size="icon-sm" variant="ghost" aria-label={t("action.close")} onClick={() => setRejectedTempo(undefined)}><X size={14} /></Button>
      </div>}
      {renderError && <div className="render-notice" role="alert">
        <span>{t(renderError)}</span>
        {history.past.length > 0 && <Button size="sm" variant="outline" onClick={undo}><Undo2 size={14} />{t("editor.revertEdit")}</Button>}
        <Button size="sm" variant="outline" onClick={() => setRenderAttempt(n => n + 1)}>{t("editor.retryRender")}</Button>
      </div>}
      <div className={`mix-area${alignMix || emptyWork ? " mix-controls-only" : ""}`}>
        {!alignMix && !emptyWork && <>
          <div className="section-line">
            <span>{mixTitle}</span><span>{peakLabel}</span>
          </div>
          {loopOverview && region
            ? <LoopOverview region={region} duration={timelineDuration} tempo={tempo}
                onChange={next => { stop(); changeLoopBounds(next); }}>
                {mixTimeline}
              </LoopOverview>
            : mixTimeline}
        </>}
        {!emptyWork && !arrangement && <div className="mix-foot">
          <span>{t("editor.shortcut")}</span>
          <span>
            {previewLayer
              ? t("editor.previewing", previewLayer.name)
              : auditionResult && auditionResult.gainReduction < 0.999
                ? t(
                    "editor.headroom",
                    (-20 * Math.log10(auditionResult.gainReduction)).toFixed(1),
                  )
                : t(auditionResult ? "editor.ready" : renderError ? "editor.renderStopped" : "editor.rendering")}
          </span>
        </div>}
        <WaveformTools
          loopOverview={loopOverview}
          onToggleOverview={!emptyWork && !timelineScope.path.length && region
            ? () => setShowLoopRange(value => !value)
            : undefined}
          barSnap={snap && tempo !== undefined}
          project={history.project}
          cue={cue}
          ready={!!result}
          busy={!result || ioBusy}
          truncated={truncated}
          tailOnly={!!fullContent && fullContent.contentEnd <= history.project.duration + 1 / SAMPLE_RATE}
          renderError={renderError}
          seamPlaying={playing === "loop-seam" || pendingPlayback === "loop-seam"}
          extendedDuration={extendedDuration}
          tailLimited={!!result?.tailLimited}
          onChange={next => {
            if (!!next.loopRegion !== !!region) setShowLoopRange(!!next.loopRegion);
            editRoot(() => next);
            if (next.duration !== history.project.duration) auditionAfterEdit();
          }}
          onLoop={() => auditionLoop()}
          onSeam={() => auditionLoop(true)}
        />
      </div>
      {!inlineArrangement && <div className="layers-heading">{trackTitle}{addMenu}</div>}
      <TreeTimeline
        masterTrack={alignMix && (
          <MasterTrack audio={auditionResult} position={transportCue} label={mixTitle} status={peakLabel}>
            {mixTimeline}
          </MasterTrack>
        )}
        emptyState={emptyWork && (
          <div className="first-track">
            <AudioLines size={42} strokeWidth={1.5} aria-hidden="true" />
            <h2>{t("track.first")}</h2>
            <div className="button-group">
              <Button disabled={!ready || ioBusy} onClick={() => addSound("library", [])}>
                <Music2 size={15} />{t("add.library")}
              </Button>
              <Button variant="outline" disabled={!ready || ioBusy} onClick={() => addSound("audio", [])}>
                <Upload size={15} />{t("add.audio")}
              </Button>
            </div>
            <Button variant="ghost" disabled={!ready || ioBusy} onClick={() => projectInput.current?.click()}>
              <FolderOpen size={15} />{t("file.open")}
            </Button>
          </div>
        )}
        trackHeight={trackHeight}
        focused={focused}
        bpm={timelineTempo}
        phraseMode={phrases.phraseMode}
        renderPhraseLane={phrases.renderPhraseLane}
        renderAdd={(path, name) => <AddSoundMenu groupName={name} disabled={ioBusy || !ready || nodeParent(history.project, path).inputs.length >= 16} onAdd={action => addSound(action, path)} />}
        onChooseNoteVoice={chooseNoteVoice}
        renderToolbar={(tools) => (
          <>
          <LayerToolbar
            {...tools}
            phraseMode={phrases.phraseMode}
            onPhraseMode={phrases.onPhraseMode}
            trackHeight={trackHeight}
            onTrackHeight={setTrackHeight}
            arrangementTools={inlineArrangement || expandedTrack ? <>
              {expandedTrack && !focused && focusToggle}
              {inlineArrangement && addMenu}
            </> : undefined}
            path={context.path}
            ids={selectedIds}
            canResetCrop={
              selectedIds.length === 1 && !!selectedLayer &&
              ((selectedLayer.sourceStart ?? 0) > 0 ||
                selectedLayer.sourceEnd < playerDuration(selectedLayer.player))
            }
            onResetCrop={() =>
              edit((p) => ({
                ...p,
                inputs: p.inputs.map((l) =>
                  l.id === selected
                    ? resetPlayerRange(l)
                    : l,
                ),
              }))
            }
            snap={snap}
            onSnap={setSnap}
            zoom={zoom}
            onZoom={tools.onZoomView}
            duration={layerTimelineDuration}
            canDuplicate={!!selectedLayer}
            onDuplicate={duplicate}
            canGroup={!!selectedIds.length && ready}
            onGroup={wrapCurrent}
            onDelete={() => removeLayers(selectedIds)}
            onMove={(target) => treeMove(context.path, selectedIds, target)}
            waveformHelp={waveformHelp}
            tailLimited={!!result?.tailLimited}
          >
            <button
              className="secondary"
              disabled={!selectedLayer}
              onClick={() =>
                edit((p) => ({
                  ...p,
                  inputs: transformLayers(p, selectedLayer!, { start: selectedScopeCue }),
                }))
              }
            >
              {t("pro.moveToCue")}
            </button>
            <button
              className="secondary"
              disabled={selectedIds.length < 2}
              onClick={() =>
                edit((p) => ({
                  ...p,
                  inputs: p.inputs.map((l) =>
                    selectedIds.includes(l.id) &&
                    !boundControl(p, l.id, "start")
                      ? {
                          ...l,
                          start: Math.max(
                            0,
                            Math.min(selectedScopeCue, p.duration - l.duration),
                          ),
                        }
                      : l,
                  ),
                }))
              }
            >
              {t("pro.alignStart")}
            </button>
            <button
              className="secondary"
              disabled={selectedIds.length < 2}
              onClick={() =>
                edit((p) => ({
                  ...p,
                  inputs: p.inputs.map((l) =>
                    selectedIds.includes(l.id) &&
                    !boundControl(p, l.id, "start")
                      ? { ...l, start: Math.max(0, selectedScopeCue - l.duration) }
                      : l,
                  ),
                }))
              }
            >
              {t("pro.alignEnd")}
            </button>
            <label>
              {t("pro.groupScale")}
              <input
                type="number"
                min={0.1}
                max={4}
                step={0.01}
                value={groupScale}
                onChange={(e) => {
                  const v = e.target.valueAsNumber;
                  if (Number.isFinite(v)) setGroupScale(clamp(v, 0.1, 4));
                }}
              />
            </label>
            <button
              className="secondary"
              disabled={!selectedLayer}
              onClick={() => {
                if (selectedLayer)
                  edit((p) => ({
                    ...p,
                    inputs: transformLayers(p, selectedLayer, {
                      duration: selectedLayer.duration * groupScale,
                    }),
                  }));
              }}
            >
              {t("action.apply")}
            </button>
          </LayerToolbar>
          {phrases.toolbar}
          </>
        )}
        root={history.project}
        viewPath={timelineScope.path}
        selected={{ path: context.path, id: selected }}
        ids={selectedIds}
        result={displayResult ?? null}
        beforeKey={
          listeningBefore
            ? nodeKey({ path: context.path, id: selected })
            : undefined
        }
        ready={!!auditionResult}
        cue={layerTimelineCue}
        duration={layerTimelineDuration}
        zoom={zoom}
        onZoom={setZoom}
        playing={playing}
        onSelect={treeSelect}
        onClearSelection={() => {
          cancelAudition();
          setSelection([]);
          setSelected("");
          selectionAnchor.current = null;
        }}
        onDeleteSelection={() => removeLayers(selectedIds)}
        onDeleteNode={removeNode}
        onPatch={(address, patch) => {
          editRoot(root => editNode(root, address, patch), patch.gain === undefined ? "" : `track-gain:${nodeKey(address)}`);
          if (patch.gain !== undefined || patch.automation?.gain || patch.muted !== undefined || patch.solo !== undefined)
            auditionAfterEdit({ address });
        }}
        onTiming={(address, patch, editDuration) =>
          editRoot((root) => {
            const parent = nodeParent(root, address.path),
              active = parent.inputs.find((l) => l.id === address.id)!;
            const inputs = transformLayers(
              { ...parent, duration: editDuration },
              active,
              patch,
            );
            if (inputs === parent.inputs) return root;
            return updateProjectAtPath(root, address.path, p => ({ ...p, inputs }));
          })
        }
        snap={snap}
        onSeekStart={beginSeek}
        onSeek={time => updateCue(timeFromPath(history.project, timelineScope.path, time, cue))}
        onSeekEnd={time => endSeek(timeFromPath(history.project, timelineScope.path, time, cue))}
        onMove={treeMove}
        onPreview={previewNode}
        onOpenNotes={openNoteGrid}
        expandedTrack={expandedTrack}
        onCollapseNotes={()=>{stop();setGridLocation(previous=>({...previous,key:""}));}}
        renderNotes={(timeline) => selectedLayer?.player.score && (
          <PhraseGrid key={gridLocation.key + ":" + gridLocation.revision}
                layer={emptyDraft?.layer ?? selectedLayer}
                timeline={emptyDraft ? { ...timeline, placement: emptyDraft.layer } : timeline}
                emptySlot={emptyDraft?.range}
                pitchView={trackPitchViews.current.get(gridLocation.key)}
                rememberPitchView={rememberPitchView}
                initialBeat={gridLocation.beat}
                follow={playing === "main"}
                onSeekTime={time=>{beginSeek();endSeek(timeFromPath(history.project,timelineScope.path,time,cue));}}
                selectedNote={selectedNote} onSelectNote={setSelectedNote}
                inspectorHost={noteInspector} inspectorVisible={inspectorVisible}
                onShowInspector={() => showSidePanel("inspector")}
                onReturnToTrack={() => {setSelectedNote(""); manager.current?.show("editor");}}
                project={project} onProject={next=>edit(()=>next)}
                onChoose={(voiceId,editInitial,phrase)=>chooseNoteVoice({path:context.path,id:selectedLayer.id},voiceId,editInitial,phrase)}
                onWrite={(notes, endBeat) => {
                  if (!emptyDraft) return edit(p => writePhrase(p, selectedLayer.id, notes, endBeat));
                  if (emptyDraft.base !== rootCurrent.current) return flash("error.scopeChanged");
                  try {
                    const next = emptyDraft.apply(notes, endBeat);
                    if (next === emptyDraft.base) return;
                    assertProjectLimits(next);
                    assertRenderBudget(next);
                    editRoot(root => root === emptyDraft.base ? next : root);
                  } catch (error) {
                    flash(error instanceof Error ? error.message : "error.project");
                  }
                }}
                onAudition={note=>previewNote({path:context.path,id:selected},note)}
                onNoteParameterEdit={note => auditionAfterEdit({ address: { path: context.path, id: selected }, note })}
          />
        )}
        onBegin={stop}
      />
      <MacroEditor
        project={project}
        onChange={(next) => {
          edit(() => next, "controls");
          if (autoAudition && mappedMacroSettings(project) !== mappedMacroSettings(next)) auditionAfterEdit();
        }}
      />
    </div>
  );
  const variants = (
    <div className="variants-content">
      <div className="variants-toolbar">
        <div className="variant-controls">
          <label className="seed-field">
            {t("editor.seed")}
            <input
              aria-label={t("editor.seed")}
              type="number"
              min="0"
              max="4294967295"
              value={project.seed}
              onChange={(e) => {
                if (
                  e.target.value !== "" &&
                  Number.isFinite(e.target.valueAsNumber)
                )
                  changeProject(
                    "seed",
                    clamp(Math.round(e.target.valueAsNumber), 0, 4294967295),
                  );
              }}
            />
          </label>
          <Range
            label={t("variants.amount")}
            value={amount}
            min={0}
            max={1}
            onChange={setAmount}
          />
        </div>
        <div className="button-group">
          <button
            className="secondary"
            onClick={() => void generate()}
            disabled={busy || !ready || !project.inputs.length}
          >
            <Shuffle size={15} />
            {t(busy ? "variants.busy" : "variants.generate")}
          </button>
          <button
            className="icon-button"
            disabled={!chosenVariants.length || ioBusy || busy}
            onClick={openExport}
            aria-label={t("variants.export")}
            title={t("variants.export")}
          >
            <Download size={16} />
          </button>
        </div>
      </div>
      <div className="variant-locks" role="group" aria-label={t("scene.keep")}>
        <span>{t("scene.keep")}</span>
        {variationFeatures.map(key => <label className="check-field" key={key} title={t("scene.keep." + key + ".hint")}>
          <input type="checkbox" checked={preserve.includes(key)} disabled={busy}
            onChange={e => setPreserve(e.target.checked ? [...preserve, key] : preserve.filter(k => k !== key))} />
          {t("scene.keep." + key)}
        </label>)}
      </div>
      {!variations.length ? (
        <p className="variant-empty">
          {t("variants.empty")}
          <span>{t("variants.hint")}</span>
        </p>
      ) : (
        <>
          <div className="variant-audition">
            <Button size="sm" variant="outline" disabled={!chosenVariants.length || !result || busy || ioBusy}
              aria-haspopup="dialog" onClick={() => { stop(); setScene("variants"); }}>
              <Gamepad2 aria-hidden="true" />{t("scene.listenChosen", chosenVariants.length)}
            </Button>
            <label className="check-field" title={t("scene.levelHelp")}>
              <input type="checkbox" checked={matchLevels} disabled={!chosenVariants.length}
                onChange={e => { stop(); setMatchLevels(e.target.checked); }}/>
              {t("scene.match")}
            </label>
            <span>{t("scene.selection", chosenVariants.length, variations.length)}</span>
          </div>
          <div className="variation-grid">
            {variations.map((v, i) => (
              <div
                className={`variation ${playing === `var-${i}` ? "playing" : ""}`}
                key={v.project.seed}
              >
                <div className="variation-top">
                  <label className="check-field">
                    <input type="checkbox" checked={checkedVariants.includes(i)}
                      aria-label={t("scene.check", i + 1)}
                      onChange={e => setCheckedVariants(e.target.checked
                        ? [...checkedVariants, i] : checkedVariants.filter(n => n !== i))} />
                    {t("variants.title", i + 1)}
                  </label>
                  <button
                    className="icon-button"
                    aria-pressed={playing === `var-${i}`}
                    aria-label={`${t(playing === `var-${i}` ? "action.stop" : "action.listen")} ${i + 1}`}
                    onClick={() => void play(matchLevels && chosenVariants.length
                      ? levelMatchedClip(chosenVariants[0].result, v.result) : v.result, `var-${i}`)}
                  >
                    {playing === `var-${i}` ? (
                      <Square size={13} />
                    ) : (
                      <Play size={13} />
                    )}
                  </button>
                </div>
                <Waveform
                  data={v.result.left}
                  right={v.result.right}
                  label={t("variants.title", i + 1)}
                />
                <div className="variation-bottom">
                  <span>{v.project.seed}</span>
                  <button
                    className="text-button"
                    onClick={() => {
                      edit(() => v.project);
                      setSelected(v.project.inputs[0]?.id ?? "");
                    }}
                  >
                    {t("action.apply")}
                  </button>
                </div>
              </div>
            ))}
          </div>
          {variationBase !== project && (
            <p className="field-help">{t("variants.old")}</p>
          )}
        </>
      )}
    </div>
  );
  return (
    <div className="app-shell" data-starting={starting || undefined}>
      <header className="app-header">
        <div className="brand">
          <AudioLines size={25} />
          <span>
            Momo<span className="brand-name">SoundForge</span>
          </span>
        </div>
        <div className="header-actions">
          <button className="text-button work-switch" disabled={ioBusy || !ready} aria-label={t("studio.works")} aria-haspopup="dialog"
            title={t("studio.works")} onClick={()=>browse("works")}>
            <FolderClosed size={16}/><span>{t("studio.works")}</span>
          </button>
          <button className="text-button work-mood" disabled={ioBusy || !ready}
            aria-haspopup="dialog" aria-description={directionName || undefined}
            aria-label={t("workspace.music")} title={[t("workspace.music"),directionName,direction?.scene].filter(Boolean).join(" · ")}
            onClick={()=>browse("music")}>
            <Music2 size={16}/><span>{directionName || t("workspace.music")}</span>
          </button>
          <button
            className="icon-button"
            disabled={!history.past.length}
            onClick={undo}
            title={t("action.undo")}
            aria-label={t("action.undo")}
          >
            <Undo2 size={17} />
          </button>
          <button
            className="icon-button"
            disabled={!history.future.length}
            onClick={redo}
            title={t("action.redo")}
            aria-label={t("action.redo")}
          >
            <Redo2 size={17} />
          </button>
          <span className="header-divider" />
          <button className="text-button" title={t("file.new")} aria-label={t("file.new")} disabled={ioBusy || !ready}
            onClick={()=>browse("new")} aria-haspopup="dialog">
            <FilePlus2 size={16} /><span>{t("file.new")}</span>
          </button>
          <button
            className="text-button"
            aria-label={t("file.open")}
            title={t("file.open")}
            disabled={ioBusy || !ready}
            onClick={() => projectInput.current?.click()}
          >
            <FolderOpen size={16} />
            <span>{t("file.open")}</span>
          </button>
          <button
            className="text-button"
            aria-label={t("file.save")}
            title={t("file.save")}
            disabled={!ready || starting || ioBusy}
            onClick={save}
          >
            <Save size={16} />
            <span>{t("file.save")}</span>
          </button>
          <button
            className="secondary export-button"
            disabled={!result || ioBusy || starting}
            onClick={openExport}
            aria-haspopup="dialog"
          >
            <Download size={16} />
            <span>{t("export.open")}</span>
          </button>
        </div>
        <div className="header-right">
          <div ref={menu} className="layout-menu" hidden={focused} />
          {focused && focusToggle}
          <AppearancePreferences />
          <LanguagePreferences />
          <MusicContext.Provider value={ai}><AITools project={history.project} {...ai} /></MusicContext.Provider>
          <SupportDialog />
          <HelpDialog />
        </div>
      </header>
      <main inert={!ready} className={!ready ? "restoring" : ""}>
        <Workbench
          contents={{
            library,
            video: (
              <VideoReferencePanel
                reference={history.project.videoReference}
                cue={cue}
                playing={playing === "main"}
                ready={!!auditionResult}
                loop={loop}
                onLoop={setLoop}
                onStop={stop}
                onSeek={updateCue}
                onToggle={() => {
                  if (playing) {
                    stop();
                    return;
                  }
                  if (!auditionResult || !history.project.videoReference)
                    return;
                  const r = history.project.videoReference;
                  const frames = Math.round(
                    (r.end - r.start) * auditionResult.sampleRate,
                  );
                  if (cue >= r.end - r.start) updateCue(0);
                  void play(
                    {
                      ...auditionResult,
                      left: auditionResult.left.slice(0, frames),
                      right: auditionResult.right.slice(0, frames),
                    },
                    "main",
                  );
                }}
                onChange={(videoReference) =>
                  editRoot((p) => ({
                    ...p,
                    videoReference,
                    duration: videoReference
                      ? Math.max(
                          p.duration,
                          videoReference.end - videoReference.start,
                        )
                      : p.duration,
                  }))
                }
              />
            ),
            editor,
            inspector: inspectingNote ? (
              <div className="track-note-inspector" ref={setNoteInspector} />
            ) : (
              <Inspector
                definitionControl={selectedLayer && (selectedLayer.player.type === "synth" || selectedLayer.player.type === "instrument") ? (
                  <div className="inspector-definition">
                    <p className="inspector-resource-name">{selectedLayer.player.type === "synth" ? (selectedLayer.player.synth?.id === "builtin.oscillator" ? t("definition.defaultSynth") : selectedLayer.player.synth?.name) : selectedLayer.player.score?.instruments.map(i => i.name).join(" · ")}</p>
                    <button onClick={() => {
                      stop();
                      if(selectedLayer.player.type==='instrument'){chooseNoteVoice({path:context.path,id:selectedLayer.id});return;}
                      const initial = synthFromPlayer(project, selectedLayer.id);
                      setDefinitionEditor({ base: rootCurrent.current, path: [...pathRef.current], id: selectedLayer.id, initial, type: selectedLayer.player.type as "instrument" | "synth" });
                    }} className="secondary">{t(selectedLayer.player.type === "instrument" ? (selectedLayer.player.score?.instruments.length ? "add.changeInstrument" : "add.chooseVoice") : "inspector.choose.synth")}</button>
                  </div>
                ) : undefined}
                onReplaceContent={
                  ready && !ioBusy
                    ? () => {
                        stop();
                        setReplacement({
                          base: rootCurrent.current,
                          address: { path: [...pathRef.current], id: selected },
                        });
                      }
                    : undefined
                }
                sourceEditor={!expandedTrack && selectedLayer?.player.score &&
                  <Button variant="outline" onClick={()=>openNoteGrid({path:context.path,id:selectedLayer.id})}>{t("grid.open")}</Button>}
                postProcessing={
                  selectedLayer && (
                    <SoundPolish
                      embedded
                      node={selectedLayer}
                      onChange={(effects) => changeLayer("effects", effects)}
                      original={listeningBefore}
                      onCompare={comparePolish}
                      preparing={preparingComparison}
                      busy={!result || preparingComparison || ioBusy}
                    />
                  )
                }
                layer={selectedLayer}
                scopeLabel={context.breadcrumbs.map(item => item.name).join(" / ")}
                project={project}
                onChange={changeLayer}
                onAuditionLayer={selectedLayer && ready && !ioBusy
                  ? () => {
                    stop();
                    previewNode({ path: context.path, id: selected });
                  } : undefined}
                onFitRange={() => edit(p => ({ ...p, inputs: p.inputs.map(l => l.id === selected ? fitPlayerRange(l) : l) }))}
                onExpose={(key) =>
                  selectedLayer &&
                  edit((p) => exposeParameter(p, selectedLayer, key))
                }
                onDuplicate={duplicate}
                onDelete={() => removeLayers([selected])}
                onEnter={() =>
                  selectedLayer && enterComposition(selectedLayer.id)
                }
              />
            ),
            variants,
          }}
          menuHost={menu}
          managerRef={manager}
          noteFocus={arrangement}
          starting={starting}
          focused={focused}
          onInspectorVisibility={setInspectorVisible}
          onMessage={(message) => flash(message)}
        />
      </main>
      <footer className="statusbar">
        <span
          className={saveState.startsWith("status.draft") ? "error-status" : ""}
        >
          <Check size={12} />
          {t(restoreError && starting ? "workspace.fetchFailed" : saveState)}
        </span>
        <span>{t(offline?"studio.offline":"app.version")}</span>
      </footer>
      {phraseRevision && phraseRevision.base === history.project && !tool &&
        <MusicContext.Provider value={ai}>
          <PhraseRevisionDialog revision={phraseRevision} onClose={() => setPhraseRevision(undefined)}
            onApply={next => {
              setPhraseRevision(undefined);
              if (rootCurrent.current !== phraseRevision.base) return flash("ai.stale");
              editRoot(root => root === phraseRevision.base ? next : root);
            }}/>
        </MusicContext.Provider>}
      {tool && <MusicContext.Provider value={ai}><WorkspaceDialog tool={tool} actions={workspaceActions} error={toolError}
        current={starting?undefined:draftWriter.current?.key} direction={starting?undefined:direction}
        project={crateBase??history.project} onClose={()=>browse()}
        apply={next=>{
          if (crateBase !== rootCurrent.current) { setToolError("error.scopeChanged");return; }
          browse();
          editRoot(p=>p===crateBase?next:p);
          auditionAfterEdit();
        }}/></MusicContext.Provider>}
      <input
        type="file"
        hidden
        ref={projectAudioInput}
        accept={AUDIO_FILE_ACCEPT}
        onChange={e => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) void startFromAudio(file);
        }}
      />
      <input
        type="file"
        hidden
        ref={projectInput}
        accept=".soundforge"
        onChange={(e) => {
          const input = e.currentTarget;
          void openProject(input.files?.[0]).finally(() => {
            input.value = "";
          });
        }}
      />
      <input
        type="file"
        hidden
        ref={compositionInput}
        accept=".soundforge"
        onChange={(e) => {
          const input = e.currentTarget;
          void importComposition(input.files?.[0]).finally(() => {
            input.value = "";
          });
        }}
      />
      <input
        type="file"
        hidden
        ref={sampleInput}
        accept="audio/*,.wav,.mp3,.ogg,.flac"
        onChange={(e) => {
          const input = e.currentTarget;
          void importSample(input.files?.[0]).finally(() => {
            input.value = "";
          });
        }}
      />
      {notice && !tool && (
        <div className="toast" role="status">
          {t(notice.key, ...notice.values)}
          <button
            className="icon-button"
            aria-label={t("action.close")}
            onClick={() => setNotice(null)}
          >
            <X size={14} />
          </button>
        </div>
      )}
      {scene && result && renderer.current && player.current && (
        <SceneDialog work={history.project} audio={result} variants={chosenVariants}
          startWithVariants={scene === "variants"} matchLevels={matchLevels} renderer={renderer.current} player={player.current}
          active={playing ?? pendingPlayback} progress={progress} play={(clip, id) => void play(clip, id)}
          stop={stop} close={() => setScene(null)} />
      )}
      <ExportDialog
        open={exportOpen}
        project={history.project}
        settings={exportSettings}
        onSettings={(settings) => {
          stop();
          if (history.project.loopRegion) setLoop(settings.loopOnly);
          setExportSettings(settings);
        }}
        previewing={isExportPreview(playing) || isExportPreview(pendingPlayback)}
        onPreview={auditionExport}
        onExportPair={() => void exportPair()}
        onExport={() => void exportCurrent()}
        onExportPack={() => void exportPack()}
        encodingStatus={encodingStatus}
        variationCount={chosenVariants.length}
        busy={!result || ioBusy || !!encodingStatus}
        output={exportOutput}
        preparing={exportPreparing}
        preparationError={exportPreparationError}
        onClose={() => {
          if (
            isExportPreview(activePlaybackRef.current) ||
            isExportPreview(pendingPlaybackRef.current)
          )
            stop();
          setExportOpen(false);
        }}
      />
      {replacement && (
        <ContentReplacementDialog
          base={replacement.base}
          address={replacement.address}
          stale={history.project !== replacement.base}
          onClose={() => setReplacement(undefined)}
          onStop={stop}
          onImport={importReplacement}
          onPlay={(p, id) => void play(() => renderer.current!.render(p), id)}
          onApply={(next) => {
            if (rootCurrent.current !== replacement.base) {
              flash("error.scopeChanged");
              return;
            }
            editRoot((p) => (p === replacement.base ? next : p));
            setReplacement(undefined);
          }}
        />
      )}
      {definitionEditor && <ResourceManager
        {...resourceProps} selectionOnly bindingType={definitionEditor.type}
        canInsert={nodeParent(definitionEditor.base,definitionEditor.path).inputs.length < 16}
        targetName={nodeParent(definitionEditor.base,definitionEditor.path).name}
        initialDefinition={definitionEditor.initial} editInitial={definitionEditor.editInitial}
        partNotes={nodeParent(definitionEditor.base,definitionEditor.path).inputs.find(l=>l.id===definitionEditor.id)?.player.score?.notes.filter(n=>n.instrumentId===definitionEditor.instrumentId)}
        stale={history.project !== definitionEditor.base}
        phraseRange={definitionEditor.phraseRange}
        trackAudible={!definitionEditor.id || trackInMix(definitionEditor.base, { path: definitionEditor.path, id: definitionEditor.id })}
        onRenderPhrase={definitionEditor.phraseRange && (async (candidate, solo) => {
          const next = projectWithBinding(candidate);
          const address = { path: definitionEditor.path, id: definitionEditor.id! };
          const audition = listeningBefore ? beforeSoundPolish(next, address) : next;
          const range = definitionEditor.phraseRange!;
          phrasePlaybackStart.current = range.start;
          const audio = await renderer.current!.render(solo ? listenToTrack(audition, address) : audition);
          return auditionExcerpt(audio, range);
        })}
        onClose={() => { stop(); setDefinitionEditor(undefined); }}
        onInsert={(p,kind) => {
          if (rootCurrent.current !== definitionEditor.base) throw Error("error.scopeChanged");
          insertSound(p,kind,definitionEditor.path); setDefinitionEditor(undefined);
        }}
        onBind={definitionEditor.id ? d => {
          const next = projectWithBinding(d);
          editRoot(() => next); setDefinitionEditor(undefined);
          const address = {path:definitionEditor.path, id:definitionEditor.id!};
          if(d.schema==="momo.instrument/v1" && gridLocation.key !== nodeKey(address)) expandTrack(address);
        } : undefined}
      />}
    </div>
  );
}
