import { AddSoundMenu, type AddSoundAction } from './AddSoundMenu';
import { followSourceLength } from './model';
import { createTrack } from './createTrack';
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
import { PHRASE_BEATS, writePhrase } from './phraseEditing';
import { parameterPreviewId, shouldLoopPlayback } from './playback';
import { AutoAuditionToggle } from './AutoAuditionToggle';
import { useParameterAudition } from './useParameterAudition';
import { scoreBeatAtTime, scoreTimeAtBeat } from './noteEditing';
import { PhraseGrid, type TrackPitchView } from "./PhraseGrid";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, WorkbenchNumberInput } from "@momo/workbench/react";
import { projectTempo, setProjectTempo, barCount } from "./projectTempo";
import { HelpDialog } from "./HelpDialog";
import { SupportDialog } from "./SupportDialog";
import { AITools } from "./AITools";
import { useAIEditor } from "./useAIEditor";
import { ContentReplacementDialog } from "./ContentReplacementDialog";
import { ResourceManager } from "./SoundLibrary";
import { readSavedSound } from "./localSoundStorage";
import { bindDefinition, definitionProject, synthFromPlayer, parseDefinition, type SoundDefinition } from "./soundDefinitions";
import { localContentCandidate } from "./contentReplacement";
import { AUDIO_FILE_ACCEPT } from "./resourceFileImport";
import { resourceFromRecording, resourceProject } from "./soundResources";
import { generateVariants } from "./aiCapabilities";
import { renderExport } from "./exportPipeline";
import { flushSync } from "react-dom";
import { VideoReferencePanel } from "./VideoReferencePanel";
import { appendInstrumentNode } from "./instrumentNode";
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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AudioLines,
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
  Check,
  ChevronRight,
  LoaderCircle,
  Pause,
  SkipBack,
  FilePlus2,
} from "lucide-react";
import JSZip from "jszip";
import type { DockWorkspace } from "@momo/workbench/dock";
import { AppearancePreferences } from "./AppearancePreferences";
import { LanguagePreferences } from "./LanguagePreferences";
import { Workbench } from "./Workbench";
import { SoundLibrary } from "./SoundLibrary";
import { Inspector, Range, CommitText } from "./Inspector";
import { Waveform } from "./Waveform";
import { PlayheadTimeline } from "./PlayheadTimeline";
import { fromPreset } from "./presets";
import {
  SAMPLE_RATE,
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
  contentRange,
  type ExportResult,
  audioResult,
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
type Variation = { project: Project; result: RenderResult };
const defaultProject = () => makeProject(t("file.untitled"));
const autoAuditionPreference = "soundforge.autoAudition.v1";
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
export default function App({ initialProject, draftKey = "current", initialPanel, initialOrigin, initialInsert, onNewWork, onHome, offline = false }: {
  offline?: boolean;
  initialProject?: Project;
  initialOrigin?: ResourceOrigin;
  initialInsert?: {project:Project;kind?:import("./soundResources").ResourceKind};
  onNewWork: (next: Project, origin?: ResourceOrigin) => Promise<void>;
  draftKey?: string;
  initialPanel?: "notes" | "library";
  onHome?: (project:Project) => void;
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
  const returningHome = useRef(false);
  const homeButton = useRef<HTMLButtonElement>(null);
  const keepEditingButton = useRef<HTMLButtonElement>(null);
  const [leaveFailure, setLeaveFailure] = useState("");
  const projectTitleInput = useRef<HTMLInputElement>(null);
  const savedSnapshot = useRef<Project | null>(null);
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
  const [gridLocation, setGridLocation] = useState({key: "", beat: 0, revision: 0});
  const rememberPitchView = useCallback((view: TrackPitchView) => {
    trackPitchViews.current.set(gridLocation.key,view);
  }, [gridLocation.key]);
  const [effectPicker, setEffectPicker] = useState<{base: Project; path: string[]}>();

  const [selected, setSelected] = useState("ice-0"),
    [ready, setReady] = useState(false),
    [saveState, setSaveState] = useState("status.loading"),
    [notice, setNotice] = useState<{
      key: string;
      values: unknown[];
    } | null>(null);
  const [rendered, setRendered] = useState<{
      project: Project;
      result: RenderResult;
      original: RenderResult;
      target: string;
    } | null>(null),
    [renderFailed, setRenderFailed] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null),
    [pendingPlayback, setPendingPlayback] = useState<string | null>(null),
    [loop, setLoop] = useState(false),
    [monitor, setMonitor] = useState(0.7),
    [progress, setProgress] = useState(0);
  const [cue, setCue] = useState(0);
  const [autoAudition, setAutoAudition] = useState(() => {
    try { return localStorage.getItem(autoAuditionPreference) !== "off"; }
    catch { return true; }
  });
  const { queue: queueAudition, cancel: cancelAudition } = useParameterAudition();
  const [workAudition, setWorkAudition] = useState<{project: Project; signal: AbortSignal} | null>(null);
  const [originalAudition, setOriginalAudition] = useState(false);
  useEffect(() => setOriginalAudition(false), [project, selected]);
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
    type?: "synth" | "instrument"; editInitial?: boolean; newInstrumentTrack?: boolean;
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
  const [variations, setVariations] = useState<Variation[]>([]),
    [variationBase, setVariationBase] = useState<Project | null>(null),
    [amount, setAmount] = useState(0.35),
    [busy, setBusy] = useState(false),
    [ioBusy, setIoBusy] = useState(false);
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
  const ai = useAIEditor({
    project: history.project,
    ready,
    exportSettings,
    publishVariants: (base, items, path) => {
      stop();
      scopeEpoch.current++;
      setEditPath(path);
      setSelection([]);
      setSelected("");
      setVariations(items);
      setVariationBase(base);
      manager.current?.show("variants");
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
      flash("status.saved");
    } catch (error) { flash(error instanceof Error ? error.message : 'error.project'); }
    finally {savingPackage.current=false;setIoBusy(false);}
  }, [flash]);
  const persistDraft = useCallback(async (snapshot:Project) => {
    const writer = draftWriter.current;
    if (!writer) throw new DOMException("Draft writer unavailable", "InvalidStateError");
    if (savingDraft.current?.snapshot === snapshot) return savingDraft.current.promise;
    if (!savingDraft.current && savedSnapshot.current === snapshot) return;
    const previousKey = writer.key;
    const promise = writer.save(snapshot).then(key => {
      if (draftWriter.current !== writer) return;
      savedSnapshot.current = snapshot;
      if (pendingDraft.current === snapshot) pendingDraft.current = null;
      if (key !== previousKey && window.location.hash === "#editor/" + previousKey) {
        window.history.replaceState(null, "", "#editor/" + key);
        flash("studio.conflictSaved");
      }
    }).finally(() => {
      if (savingDraft.current?.promise === promise) savingDraft.current = null;
    });
    savingDraft.current = {snapshot,promise};
    return promise;
  }, [flash]);
  async function returnHome() {
    if (!onHome || returningHome.current) return;
    stop();
    returningHome.current = true;
    try {
      if (ready) {
        let snapshot: Project;
        do {
          snapshot = rootCurrent.current;
          await persistDraft(snapshot);
          if (!alive.current) return;
        } while (snapshot !== rootCurrent.current);
      }
    } catch (error) {
      if (alive.current) {
        const reason = draftFailureStatus(error);
        setSaveState(reason);
        setLeaveFailure(reason);
      }
      return;
    }
    onHome(rootCurrent.current);
  }
  function keepEditing() {
    returningHome.current = false;
    setLeaveFailure("");
  }
  useEffect(() => {
    alive.current = true;
    renderer.current = createRenderer();
    player.current = new AudioPlayer();
    let cancelled = false;
    const flush = () => {
      const snapshot = pendingDraft.current;
      if (snapshot && !returningHome.current) void persistDraft(snapshot).catch(error => {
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
      .then((p) => {
        if (cancelled) return;
        if (p) {
          const restored = nodeDocument(p);
          if (draftWriter.current?.project) savedSnapshot.current = restored;
          if (initialOrigin) resourceOrigins.current.saved(restored, initialOrigin);
          setHistory({ past: [], project: restored, future: [] });
          const first = initialPanel === "notes" ? p.inputs.find(l => l.player.score) ?? p.inputs[0] : p.inputs[0];
          setSelected(first?.id ?? "");
          if (initialPanel === "notes" && first?.player.score)
            setGridLocation({key: nodeKey({path:[], id:first.id}), beat:0, revision:0});
          if (!initialProject) flash(draftWriter.current?.key !== draftKey ? "studio.conflictSaved" : "status.restored");
        }
        setSaveState("status.local");
        setReady(true);
      })
      .catch(error => {
        if (!cancelled) setSaveState(draftFailureStatus(error, "status.draftRestoreFailed"));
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
  }, [flash, initialProject, initialOrigin, initialPanel, draftKey, persistDraft, cancelAudition]);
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
    pendingDraft.current = history.project;
    setSaveState("status.saving");
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (returningHome.current) return;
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
    let cancelled = false;
    setRenderFailed(false);
    const abort = new AbortController();
    const timer = setTimeout(
      () => {
        renderer
          .current!.render(history.project, abort.signal)
          .then(async (result) => {
            if (cancelled) return;
            const original = selected
              ? await renderer.current!.render(
                  beforeSoundPolish(history.project, {
                    path: context.path,
                    id: selected,
                  }),
                  abort.signal,
                )
              : result;
            const frames = Math.max(result.left.length, original.left.length);
            if (!cancelled)
              setRendered({
                project: history.project,
                result: padAudition(result, frames),
                original: padAudition(original, frames),
                target: nodeKey({ path: context.path, id: selected }),
              });
          })
          .catch((error) => {
            if (!cancelled) {
              setRenderFailed(true);
              flash(
                ["error.renderBudget","error.scRuntime","error.soundFontRuntime","error.scVersion","error.scSignal"].includes(error?.message)
                  ? error.message
                  : "error.render",
              );
            }
          });
      },
      history.project.duration > 10 ? 180 : 90,
    );
    return () => {
      cancelled = true;
      abort.abort();
      clearTimeout(timer);
    };
  }, [history.project, selected, JSON.stringify(context.path), ready, flash]);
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
    const {project: edited, signal} = workAudition;
    if (!signal.aborted && edited === history.project && !renderFailed) {
      if (!result) return;
      void play(result, parameterPreviewId, false, signal);
    }
    setWorkAudition(null);
  }, [workAudition, history.project, result, renderFailed, play]);
  function auditionAfterEdit(address?: NodeAddress, note?: NoteEvent) {
    if (!autoAudition || !ready || ioBusy || !player.current) return;
    // Unlock audio during the actual input gesture; playback waits for the committed edit.
    if (player.current.context?.state !== "running") void player.current.prepare().catch(() => {});
    const previous = history.project;
    queueAudition(signal => {
      const edited = rootCurrent.current;
      if (previous === edited || !edited.inputs.length || !alive.current) return;
      if (address && note) {
        previewNote(address, note, signal);
      } else if (address) {
        void play(() => renderer.current!.render(isolatedNode(edited, address), signal), parameterPreviewId, false, signal);
      } else {
        // The waveform renderer is already producing the edited mix.
        setWorkAudition({project: edited, signal});
      }
    });
  }
  function toggleAutoAudition(enabled: boolean) {
    if (activePlaybackRef.current === parameterPreviewId || pendingPlaybackRef.current === parameterPreviewId) stop();
    else cancelAudition();
    setAutoAudition(enabled);
    try { localStorage.setItem(autoAuditionPreference, enabled ? "on" : "off"); }
    catch { /* The setting still applies to this session. */ }
  }
  const comparisonReady =
    !!result &&
    rendered?.target === nodeKey({ path: context.path, id: selected });
  const auditionResult =
    originalAudition && comparisonReady ? rendered.original : result;
  // Keep the last waveform during edits, but never use it for playback/export.
  // Unrelated documents have new node IDs and must not inherit this preview.
  const sharesNode = (nodes: PlayerInput[], previous: Set<string>): boolean =>
    nodes.some(
      (node) =>
        previous.has(node.id) ||
        (node.player.mix &&
          sharesNode(node.player.mix.inputs, previous)),
    );
  const previousIds = new Set<string>();
  const collectIds = (nodes: PlayerInput[]) =>
    nodes.forEach((node) => {
      previousIds.add(node.id);
      if (node.player.mix) collectIds(node.player.mix.inputs);
    });
  if (rendered) collectIds(rendered.project.inputs);
  const displayResult =
    auditionResult ??
    (sharesNode(history.project.inputs, previousIds) ? rendered?.result : null);
  const phrasePlaybackStart = useRef(0);
  const transportCue = playing?.startsWith("phrase-preview-")
    ? phrasePlaybackStart.current + progress * playbackDuration.current : cue;
  const timelineDuration = history.project.duration;
  const layerTimelineDuration = timelineScope.project.duration;
  const layerTimelineCue = timeAtPath(history.project, timelineScope.path, transportCue) ?? -1;
  const selectedScopeCue = timeAtPath(history.project, context.path, cue) ?? 0;
  const comparePolish = (original: boolean) => {
    if (
      !result ||
      !rendered ||
      !comparisonReady ||
      original === originalAudition
    )
      return;
    setOriginalAudition(original);
    // Both buffers are ready: replace playback at the current cursor, without changing the project.
    if (
      activePlaybackRef.current === "main" ||
      pendingPlaybackRef.current === "main"
    )
      void play(original ? rendered.original : result, "main", true);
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
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement,
        typing =
          target instanceof HTMLInputElement ||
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
        save();
        return;
      }
      if (typing) return;
      if (e.code === "Space") {
        if (target.closest('button, [role="button"], summary')) return;
        e.preventDefault();
        if (playing || pendingPlayback) stop();
        else if (result) void play(auditionResult!, "main");
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [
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
  const inspectingNote = !!expandedTrack && !!selectedLayer?.player.score?.notes.some(n => n.id === selectedNote);
  const tempo = projectTempo(history.project);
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
      originalAudition &&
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
      signal ? parameterPreviewId : `note-${nodeKey(address)}-${note.id}`,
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
    if (action === 'effects') {
      setEffectPicker({base: rootCurrent.current, path: [...path]});
      return;
    }
    if (action === 'notes') {
      setDefinitionEditor({base:rootCurrent.current, path:[...path], type:"instrument", newInstrumentTrack:true});
      return;
    }
    if (action === 'group' || action === 'impact') {
      try {
        const next = createTrack(rootCurrent.current, path, action, t(action === 'group' ? 'add.groupName' : 'impact.defaultName'));
        editRoot(() => next.root);
        setEditPath(path); setSelected(next.id); setSelection([next.id]);
        manager.current?.show('inspector');
      } catch (error) { flash(error instanceof Error ? error.message : 'error.project'); }
      return;
    }
    flushSync(() => { setEditPath(path); setSelected(''); setSelection([]); });
    if (action === 'library') setDefinitionEditor({ base: rootCurrent.current, path: [...path] });
    else if (action === 'audio') sampleInput.current?.click();
    else compositionInput.current?.click();
  }
  function expandTrack(address: NodeAddress, beat = 0) {
    setSelectedNote("");
    if (timelineScope.path.some((id,i)=>id!==address.path[i])) setTimelinePath(address.path);
    else for (let i=timelineScope.path.length;i<address.path.length;i++) {
      const group = nodeParent(rootCurrent.current,address.path.slice(0,i)).inputs.find(l=>l.id===address.path[i]);
      if (group && needsSourceTimeline(group)) {setTimelinePath(address.path);break;}
    }
    setGridLocation(previous => ({key: nodeKey(address), beat, revision: previous.revision + 1}));
    manager.current?.show("editor");
  }
  function openNoteGrid(address: NodeAddress, beat?: number) {
    treeSelect(address);
    const layer = nodeParent(rootCurrent.current,address.path).inputs.find(l=>l.id===address.id);
    const localTime = timeAtPath(rootCurrent.current,address.path,cue);
    let target = beat ?? (layer?.player.score && localTime !== undefined && localTime !== null &&
      localTime >= layer.start && localTime < layer.start + layer.duration ? scoreBeatAtTime(layer,localTime) : 0);
    if (beat === undefined && layer?.player.score) {
      const score = layer.player.score;
      const firstBeat = layer.sourceStart * score.bpm / 60;
      const lastBeat = layer.sourceEnd * score.bpm / 60;
      const notes = score.notes.filter(n => n.start < lastBeat && n.start + n.duration > firstBeat);
      if (notes.length && !notes.some(n => n.start + n.duration > target && n.start < target + PHRASE_BEATS)) {
        const nearest = notes.reduce((a,b) => Math.abs(a.start - target) <= Math.abs(b.start - target) ? a : b);
        target = Math.max(firstBeat, nearest.start);
      }
    }
    expandTrack(address,Math.max(0,target));
  }
  function chooseNoteVoice(address: NodeAddress,voiceId?:string,editInitial = false, phrase?: {start: number; cycleOffset: number}) {
    treeSelect(address);
    const base=rootCurrent.current, parent=nodeParent(base,address.path);
    const layer = parent.inputs.find(l=>l.id===address.id);
    const voices = layer?.player.score?.instruments;
    const instrument=voices?.find(i=>i.id===voiceId)??voices?.[0];
    const dependencies=new Set(instrument ? instrumentAssets(instrument) : []);
    const initial=instrument?parseDefinition({schema:'momo.instrument/v1',instrument,assets:Object.fromEntries(Object.entries(parent.assets).filter(([id])=>dependencies.has(id)))}):undefined;
    let phraseRange;
    if (phrase && layer?.player.score) {
      const edge = (beat: number) => timeFromPath(base, address.path,
        clamp(scoreTimeAtBeat(layer, beat) + phrase.cycleOffset, layer.start, layer.start + layer.duration), cue);
      const a = edge(phrase.start), b = edge(phrase.start + PHRASE_BEATS);
      const start = Math.max(0, Math.min(a, b)), end = Math.min(base.duration, Math.max(a, b));
      if (end > start) phraseRange = { start, end };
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
    const effect = kind==='synth' || kind==='recording';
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
    manager.current?.show(effect ? "inspector" : "editor");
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
    if (Object.is(previous, value) || (key === "impact" && JSON.stringify(previous) === JSON.stringify(value))) return;
    edit(
      (p) => {
        const before = p.inputs.find(l => l.id === selected);
        if (!before || boundControl(p, before.id, key)) return p;
        const after = withLayerValue(before, key, value);
        const duration = key === "generatorDuration" && before.player.synth?.scProgram?.voice === "authored-v1" && before.player.synth.scProgram.controls?.some(c => c.bind === "duration")
          ? followSourceLength(p, before, after) : p.duration;
        return {...p, duration, inputs: p.inputs.map(l => l === before ? after : l)};
      },
      controlKey ? `${selected}:${key}:${controlKey}` : `${selected}:${key}`,
    );
    if (key !== "name" && key !== "locked")
      auditionAfterEdit(key === "start" ? undefined : {path: context.path, id: selected});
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
    manager.current?.show("inspector");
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
      renderer.current!.render(project, signal),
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
        `${safeFilename(exportSettings.prefix || history.project.name)}_01.${exportSettings.format}`,
        AUDIO_MIME[exportSettings.format],
      );
      flash("status.exported");
    } catch {
      flash("error.encode");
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
    }, "export-preview");
  };
  const auditionLoop = (seam = false) => {
    if (!result || !history.project.loopRegion) return;
    const audio = makeLoop(result, history.project.loopRegion);
    void play(
      seam ? seamPreview(audio) : audio,
      seam ? "loop-seam" : "loop-region",
    );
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
      for (const next of generateVariants(base, { amount })) {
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
      const zip = new JSZip(),
        manifest: {
          file: string;
          project: string;
          seed: number;
          sampleRate: number;
          duration: number;
        }[] = [];
      for (const [i, v] of variations.entries()) {
        const name = `${safeFilename(exportSettings.prefix || v.project.name)}_${String(i + 1).padStart(2, "0")}`;
        const { output, bytes } = await encodedOutput(
          v.project,
          exportSettings,
        );
        zip.file(`${name}.${exportSettings.format}`, bytes);
        zip.file(
          `${name}.soundforge`,
          await packProject(v.project),
        );
        manifest.push({
          file: `${name}.${exportSettings.format}`,
          project: `${name}.soundforge`,
          seed: v.project.seed,
          sampleRate: output.sampleRate,
          duration: output.left.length / output.sampleRate,
        });
      }
      zip.file(
        "manifest.json",
        JSON.stringify(
          {
            schema: "momo.soundforge-pack/v1",
            format: exportSettings.format,
            channels: exportSettings.mono ? 1 : 2,
            settings: exportSettings,
            variations: manifest,
          },
          null,
          2,
        ),
      );
      const blob = await zip.generateAsync({
        type: "blob",
        compression: "STORE",
      });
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
  const fullContentEnd = result
    ? contentRange(history.project, result).tailEnd
    : history.project.duration;
  const extendedDuration = Math.max(
    0.1,
    Math.ceil(fullContentEnd * 1000) / 1000,
  );
  const truncated =
    !!result &&
    fullContentEnd > history.project.duration + 1 / result.sampleRate;
  const compareName = project.inputs.find((l) => l.id === selected)?.name ?? "";
  async function openResourceProject(next: Project, origin?: ResourceOrigin) {
    if (switchingWork.current) return;
    switchingWork.current = true;
    setIoBusy(true);
    stop();
    try {
      await persistDraft(rootCurrent.current);
      await onNewWork(next, origin);
    } catch {
      flash("studio.draftError");
    } finally {
      switchingWork.current = false;
      if (alive.current) setIoBusy(false);
    }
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
    onAudition:(getAudio:()=>Promise<RenderResult>,key:string)=>{void play(getAudio,key);},
    onStop: stop, onRender: (p: Project) => renderer.current!.render(p),
    onImportAudio: async (file: File) => (await decodeLocalAudio(file)).asset,
  };
  const library = <SoundLibrary {...resourceProps} saveHost={librarySaveHost}/>;
  const autoPreviewing = playing === parameterPreviewId || pendingPlayback === parameterPreviewId;
  const editor = (
    <div className={expandedTrack ? "editor-content note-focus" : "editor-content"}>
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
        <div>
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
            <Button
              variant="outline"
              onClick={() => {
                const dock = manager.current;
                if (!dock) return;
                if (dock.has("video")) dock.show("video");
                else dock.control([{ action: "preset", preset: "video" }]);
              }}
            >
              {t("video.title")}
            </Button>
            <div ref={setLibrarySaveHost} />
          </div>
        </div>
      </div>
      <div className="transport" role="group" aria-label={t("music.workPlayback")}>
        <button
          className="primary play-button momo-button"
          data-variant="primary"
          disabled={!auditionResult && !autoPreviewing && playing !== "main" && pendingPlayback !== "main"}
          onClick={() => {
            if (autoPreviewing || playing === "main" || pendingPlayback === "main") stop();
            else if (auditionResult) void play(auditionResult, "main");
          }}
        >
          {playing === "main" ? <Pause size={16} fill="currentColor" />
            : autoPreviewing || pendingPlayback === "main" ? <Square size={16} fill="currentColor" />
            : <Play size={16} fill="currentColor" />}
          {t(playing === "main" ? "action.pause" : autoPreviewing || pendingPlayback === "main" ? "action.stop" : "music.playWork")}
        </button>
        <button
          className="icon-button"
          aria-label={t("action.rewind")}
          title={t("action.rewind")}
          disabled={!ready}
          onClick={rewind}
        >
          <SkipBack size={16} />
        </button>
        <label className="check-field">
          <input
            type="checkbox"
            checked={loop}
            onChange={(e) => setLoop(e.target.checked)}
          />
          {t("editor.loop")}
        </label>
        <AutoAuditionToggle enabled={autoAudition} onChange={toggleAutoAudition} />
        <span className="transport-spacer" />
        {tempo !== undefined && <label className="work-tempo">
          <span>{t("music.tempo")} <small>BPM</small></span>
          <WorkbenchNumberInput className="work-tempo-value" label={t("music.tempo")} value={tempo} min={20} max={300} step={1}
            onValueCommit={value => {
              if (value === tempo) return;
              editRoot(p => setProjectTempo(p, value), "work-tempo");
              auditionAfterEdit();
            }} />
          <small>{t("music.bars", barCount(history.project.duration, tempo))}</small>
        </label>}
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
        <span className="time-readout">
          {(previewLayer ? progress * playbackDuration.current : transportCue).toFixed(
            3,
          )}{" "}
          <span>/ {timelineDuration.toFixed(2)} s</span>
        </span>
      </div>
      <div className="mix-area">
        <div className="section-line">
          <span>
            {t("editor.mix")}
            {originalAudition && ` · ${t("polish.original")}`}
          </span>
          <span>
            {auditionResult
              ? `${t("editor.peak")} ${db(auditionResult.peak)} dBFS`
              : t(renderFailed ? "error.render" : "editor.rendering")}
          </span>
        </div>
        <PlayheadTimeline
          duration={timelineDuration}
          loopRegion={history.project.loopRegion}
          position={transportCue}
          left={displayResult?.left}
          right={displayResult?.right}
          disabled={!auditionResult}
          version={history.project}
          onLoopBegin={stop}
          onLoopChange={(loopRegion) =>
            editRoot((p) => ({
              ...p,
              loopRegion: {
                ...p.loopRegion!,
                ...loopRegion,
                crossfade: Math.min(
                  p.loopRegion?.crossfade ?? 0,
                  (loopRegion.end - loopRegion.start) / 2,
                ),
              },
            }))
          }
          onSeekStart={beginSeek}
          onSeek={updateCue}
          onSeekEnd={endSeek}
        />
        <div className="mix-foot">
          <span>{t("editor.shortcut")}</span>
          <span>
            {previewLayer
              ? t("editor.previewing", previewLayer.name)
              : auditionResult && auditionResult.gainReduction < 0.999
                ? t(
                    "editor.headroom",
                    (-20 * Math.log10(auditionResult.gainReduction)).toFixed(1),
                  )
                : t(auditionResult ? "editor.ready" : "editor.rendering")}
          </span>
        </div>
        <WaveformTools
          project={history.project}
          cue={cue}
          ready={!!result}
          busy={!result || ioBusy}
          truncated={truncated}
          extendedDuration={extendedDuration}
          tailLimited={!!result?.tailLimited}
          onChange={next => {
            editRoot(() => next);
            if (next.duration !== history.project.duration) auditionAfterEdit();
          }}
          onLoop={() => auditionLoop()}
          onSeam={() => auditionLoop(true)}
        />
      </div>
      <div className="layers-heading">
        <div className="layer-title-status">
          <h2>{timelineScope.path.length ? t("player.localTimeline", timelineScope.breadcrumbs[timelineScope.breadcrumbs.length - 1].name) : t("tree.title")}</h2>
          <span
            className="field-help"
            role="status"
            title={
              !auditionResult
                ? t("tree.waveUpdating")
                : originalAudition && comparisonReady
                  ? t("tree.waveBefore", compareName)
                  : t("tree.waveAfter")
            }
          >
            {!auditionResult
              ? t("tree.waveUpdating")
              : t(
                  originalAudition && comparisonReady
                    ? "tree.waveBeforeShort"
                    : "tree.waveAfterShort",
                )}
          </span>
        </div>
        <AddSoundMenu disabled={ioBusy || !ready || nodeParent(history.project, timelineScope.path).inputs.length >= 16}
          onAdd={action => addSound(action, timelineScope.path)} />
      </div>
      <TreeTimeline
        renderAdd={(path, name) => <AddSoundMenu groupName={name} disabled={ioBusy || !ready || nodeParent(history.project, path).inputs.length >= 16} onAdd={action => addSound(action, path)} />}
        onChooseNoteVoice={chooseNoteVoice}
        renderToolbar={(tools) => (
          <LayerToolbar
            {...tools}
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
            waveformHelp={
              !auditionResult
                ? t("tree.waveUpdating")
                : originalAudition && comparisonReady
                  ? t("tree.waveBefore", compareName)
                  : t("tree.waveAfter")
            }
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
        )}
        root={history.project}
        viewPath={timelineScope.path}
        selected={{ path: context.path, id: selected }}
        ids={selectedIds}
        result={displayResult ?? null}
        beforeKey={
          originalAudition && comparisonReady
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
          editRoot((root) => editNode(root, address, patch));
          if (patch.muted !== undefined || patch.solo !== undefined) auditionAfterEdit();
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
                layer={selectedLayer} timeline={timeline}
                pitchView={trackPitchViews.current.get(gridLocation.key)}
                rememberPitchView={rememberPitchView}
                initialBeat={gridLocation.beat}
                follow={playing === "main"}
                onSeekTime={time=>{beginSeek();endSeek(timeFromPath(history.project,timelineScope.path,time,cue));}}
                selectedNote={selectedNote} onSelectNote={setSelectedNote}
                inspectorHost={noteInspector} inspectorVisible={inspectorVisible}
                onShowInspector={() => manager.current?.show("inspector")}
                onReturnToTrack={() => {setSelectedNote(""); manager.current?.show("editor");}}
                project={project} onProject={next=>edit(()=>next)}
                onChoose={(voiceId,editInitial,phrase)=>chooseNoteVoice({path:context.path,id:selectedLayer.id},voiceId,editInitial,phrase)}
                onWrite={(notes,endBeat)=>{if(selectedLayer)edit(p=>writePhrase(p,selectedLayer.id,notes,endBeat));}}
                onAudition={note=>previewNote({path:context.path,id:selected},note)}
                onNoteParameterEdit={note=>auditionAfterEdit({path:context.path,id:selected},note)}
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
            disabled={!variations.length || ioBusy}
            onClick={() => setExportOpen(true)}
            aria-label={t("variants.export")}
            title={t("variants.export")}
          >
            <Download size={16} />
          </button>
        </div>
      </div>
      {!variations.length ? (
        <p className="variant-empty">
          {t("variants.empty")}
          <span>{t("variants.hint")}</span>
        </p>
      ) : (
        <>
          <div className="variation-grid">
            {variations.map((v, i) => (
              <div
                className={`variation ${playing === `var-${i}` ? "playing" : ""}`}
                key={v.project.seed}
              >
                <div className="variation-top">
                  <span>{t("variants.title", i + 1)}</span>
                  <button
                    className="icon-button"
                    aria-pressed={playing === `var-${i}`}
                    aria-label={`${t(playing === `var-${i}` ? "action.stop" : "action.listen")} ${i + 1}`}
                    onClick={() => void play(v.result, `var-${i}`)}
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
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <AudioLines size={25} />
          <span>
            Momo<span className="brand-name">SoundForge</span>
          </span>
        </div>
        <div className="header-actions">
          {onHome && <button ref={homeButton} className="text-button" disabled={ioBusy} onClick={returnHome}>{t("studio.home")}</button>}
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
          <DropdownMenu>
            <DropdownMenuTrigger className="text-button" title={t("file.new")} aria-label={t("file.new")} disabled={!ready || ioBusy}>
              <FilePlus2 size={16} /><span>{t("file.new")}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => void openResourceProject(defaultProject())}>{t("file.startBlank")}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => projectAudioInput.current?.click()}>{t("file.startAudio")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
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
            disabled={!ready}
            onClick={save}
          >
            <Save size={16} />
            <span>{t("file.save")}</span>
          </button>
          <button
            className="secondary export-button"
            disabled={!result || ioBusy}
            onClick={() => setExportOpen(true)}
            aria-haspopup="dialog"
          >
            <Download size={16} />
            <span>{t("export.open")}</span>
          </button>
        </div>
        <div className="header-right">
          <div ref={menu} className="layout-menu" />
          <AppearancePreferences />
          <LanguagePreferences />
          <AITools project={history.project} {...ai} />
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
                      original={originalAudition}
                      onCompare={comparePolish}
                      busy={!comparisonReady || ioBusy}
                    />
                  )
                }
                layer={selectedLayer}
                scopeLabel={context.breadcrumbs.map(item => item.name).join(" / ")}
                project={project}
                onChange={changeLayer}
                onPreviewImpact={selectedLayer?.player.type === 'impact' && ready && !ioBusy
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
          noteFocus={!!expandedTrack}
          onInspectorVisibility={setInspectorVisible}
          onMessage={(message) => flash(message)}
        />
      </main>
      <footer className="statusbar">
        <span
          className={saveState.startsWith("status.draft") ? "error-status" : ""}
        >
          <Check size={12} />
          {t(saveState)}
        </span>
        <span>{t(offline?"studio.offline":"app.version")}</span>
      </footer>
      {onHome && leaveFailure && <Dialog open onOpenChange={open => { if (!open) keepEditing(); }}>
        <DialogContent className="resource-close-confirmation" role="alertdialog" showCloseButton={false}
          initialFocus={keepEditingButton} finalFocus={homeButton}>
          <DialogHeader>
            <DialogTitle>{t("draft.leaveTitle")}</DialogTitle>
            <DialogDescription>{t(leaveFailure)} {t("draft.leaveConsequence")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="resource-close-actions">
            <Button ref={keepEditingButton} variant="outline" onClick={keepEditing}>{t("resources.keep")}</Button>
            <Button variant="destructive" onClick={() => {
              pendingDraft.current = null;
              onHome(rootCurrent.current);
            }}>{t("draft.leaveWithoutSaving")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>}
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
      {notice && (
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
      <ExportDialog
        open={exportOpen}
        project={history.project}
        settings={exportSettings}
        onSettings={(settings) => {
          stop();
          setExportSettings(settings);
        }}
        onPreview={auditionExport}
        onExport={() => void exportCurrent()}
        onExportPack={() => void exportPack()}
        encodingStatus={encodingStatus}
        variationCount={variations.length}
        busy={!result || ioBusy || !!encodingStatus}
        output={exportOutput}
        preparing={exportPreparing}
        preparationError={exportPreparationError}
        onClose={() => {
          if (
            activePlaybackRef.current === "export-preview" ||
            pendingPlaybackRef.current === "export-preview"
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
      {effectPicker && <ResourceManager {...resourceProps} selectionOnly effectsOnly targetName={nodeParent(effectPicker.base,effectPicker.path).name} stale={effectPicker.base !== history.project}
        canInsert={effectPicker.base === history.project && nodeParent(effectPicker.base, effectPicker.path).inputs.length < 16}
        onClose={()=>{stop(); setEffectPicker(undefined);}}
        onInsert={(p,kind)=>{
          if (rootCurrent.current !== effectPicker.base) {flash("error.scopeChanged"); return;}
          try {insertSound(p, kind, effectPicker.path); setEffectPicker(undefined);}
          catch (error) {flash(error instanceof Error ? error.message : "error.project");}
        }}/>}
      {definitionEditor && <ResourceManager
        {...resourceProps} selectionOnly bindingType={definitionEditor.type}
        canInsert={nodeParent(definitionEditor.base,definitionEditor.path).inputs.length < 16}
        targetName={nodeParent(definitionEditor.base,definitionEditor.path).name}
        newInstrumentTrack={definitionEditor.newInstrumentTrack}
        initialDefinition={definitionEditor.initial} editInitial={definitionEditor.editInitial}
        partNotes={nodeParent(definitionEditor.base,definitionEditor.path).inputs.find(l=>l.id===definitionEditor.id)?.player.score?.notes.filter(n=>n.instrumentId===definitionEditor.instrumentId)}
        stale={history.project !== definitionEditor.base}
        onRenderPhrase={definitionEditor.phraseRange && (async candidate => {
          const next = projectWithBinding(candidate);
          const audition = originalAudition ? beforeSoundPolish(next, { path: definitionEditor.path, id: definitionEditor.id! }) : next;
          const range = definitionEditor.phraseRange!;
          phrasePlaybackStart.current = range.start;
          return makeLoop(await renderer.current!.render(audition), { ...range, crossfade: 0 });
        })}
        onClose={() => { stop(); setDefinitionEditor(undefined); }}
        onInsert={(p,kind) => {
          if (rootCurrent.current !== definitionEditor.base) throw Error("error.scopeChanged");
          insertSound(p,kind,definitionEditor.path); setDefinitionEditor(undefined);
        }}
        onBind={definitionEditor.newInstrumentTrack ? d => {
          if (rootCurrent.current !== definitionEditor.base || d.schema !== "momo.instrument/v1") throw Error("error.scopeChanged");
          insertSound(definitionProject(d), "instrument", definitionEditor.path);
        } : definitionEditor.id ? d => {
          const next = projectWithBinding(d);
          editRoot(() => next); setDefinitionEditor(undefined);
          const address = {path:definitionEditor.path, id:definitionEditor.id!};
          if(d.schema==="momo.instrument/v1" && gridLocation.key !== nodeKey(address)) expandTrack(address);
        } : undefined}
      />}
    </div>
  );
}
