import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type CSSProperties,
} from "react";
import {
  Button, Checkbox, Field, FieldLabel, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger, Popover, PopoverContent,
  PopoverTrigger,
} from "@momo/workbench/react";
import { ChevronDown, Ellipsis, Music2 } from "lucide-react";
import { createPortal } from "react-dom";
import { language, t } from "./i18n";
import {
  MAX_SCORE_NOTES,
  beatsToSeconds,
  secondsToBeats,
  scoreRegions,
  type Instrument,
  type NoteEvent,
  type SampleRegion,
} from "./instruments";
import { useTrackViewport, type TrackTimeline } from "./useTrackViewport";
import { trackBeatWindows, placedSpan, canExtendScore, gridBarNumber } from "./trackGridTime";
import type { TimeRange } from "./playerPlayback";
import { scoreTimeAtBeat } from "./noteEditing";
import "./notes-workspace.css";
import type { PlayerInput, Project } from "./model";
import { pitchName, editNote } from "./noteEditing";
import { constrainNotePitch, noteCoverageIssue } from "./noteCoverage";
import { getPerformanceEditor, performanceEditorText } from "./performanceEditors";
import { getChordAction } from "./instrumentActions";
import { SelectedNoteProperties } from "./BasicScoreEditor";
import { ScoreTools } from "./ScoreEditor";
import {
  PHRASE_BEATS,
  planPhraseCopy,
  chordAtNote,
  chordSpacingMs,
  playableKeys,
  moveNoteToLane,
  padNote,
  melodyPitchRows,
  spreadChord,
} from "./phraseEditing";

export type GridActions = {
  project: Project;
  onProject: (p: Project) => void;
  selectedNote: string;
  onSelectNote: (id: string) => void;
  onWrite: (notes: NoteEvent[], end: number) => void;
  onAudition: (note: NoteEvent) => void;
  onChoose: (
    id?: string,
    edit?: boolean,
    phrase?: { start: number; cycleOffset: number },
  ) => void;
};
export type TrackPitchView = {voiceId:string; octave:number | "used" | null};
type GridProps = GridActions & {
  onNoteParameterEdit?: (note: NoteEvent) => void;
  pitchView?: TrackPitchView;
  rememberPitchView:(view:TrackPitchView)=>void;
  inspectorHost: HTMLDivElement | null;
  inspectorVisible: boolean;
  onShowInspector: () => void;
  onReturnToTrack: () => void;
  layer: PlayerInput;
  initialBeat: number;
  emptySlot?: TimeRange;
  timeline: TrackTimeline;
  follow: boolean;
  onSeekTime: (time: number) => void;
};
export type PhraseGridProps = GridProps & {
  instrument?: Instrument;
  onSelectVoice: (voiceId: string) => void;
};
type Gesture = {
  pointer: number;
  x: number;
  y: number;
  clientX: number;
  clientY: number;
  free: boolean;
  scrollLeft: number;
  note: NoteEvent;
  mode: "move" | "resize";
  score: PlayerInput["player"]["score"];
};
const displayBeat = (start: number) => Number((start + 1).toFixed(4));

export function PhraseGrid(props: GridProps) {
  const score = props.layer.player.score!;
  const [voiceId, setVoiceId] = useState(() => {
    const remembered = score.instruments.find(i => i.id === props.pitchView?.voiceId);
    if (remembered) return remembered.id;
    const nearest = score.notes.reduce<NoteEvent | undefined>((best, n) =>
      !best || Math.abs(n.start - props.initialBeat) < Math.abs(best.start - props.initialBeat) ? n : best, undefined);
    return nearest?.instrumentId ?? score.instruments[0]?.id;
  });
  const instrument = score.instruments.find(i => i.id === voiceId) ?? score.instruments[0];
  const CustomEditor = getPerformanceEditor(instrument).scoreComponent;
  function selectVoice(id: string) {
    props.rememberPitchView({voiceId:id, octave:null});
    setVoiceId(id);
  }
  const view = {...props, instrument, onSelectVoice:selectVoice};
  if (!CustomEditor) return <NoteGrid {...view}/>;
  const note = score.notes.find(n => n.id === props.selectedNote && n.instrumentId === instrument?.id);
  return <>
    <div className="inline-grid-controls custom-grid-controls">
      {score.instruments.length > 1 && <label className="grid-step">
        {t("score.instrument")}
        <select value={instrument?.id} onChange={event => {
          const id = event.target.value;
          props.onSelectNote("");
          selectVoice(id);
        }}>
          {score.instruments.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
        </select>
      </label>}
      {note && <TrackNoteInspector view={view} note={note} region={scoreRegions(score, props.layer.player.noiseSeed).get(note.id)}
        onUpdate={next => {
          props.onWrite(score.notes.map(n => n.id === next.id ? next : n), next.start + next.duration);
          if (next.instrumentId !== instrument?.id) selectVoice(next.instrumentId);
        }}
        onRemove={id => {
          props.onWrite(score.notes.filter(n => n.id !== id), 0);
          props.onSelectNote("");
        }}/>}
    </div>
    <CustomEditor {...view}/>
  </>;
}

type NoteInspectorProps = {
  view: PhraseGridProps;
  note: NoteEvent;
  region?: SampleRegion;
  onUpdate: (next: NoteEvent) => void;
  onRemove: (id: string) => void;
};

function TrackNoteInspector({view, note, region, onUpdate, onRemove}: NoteInspectorProps) {
  return <>
    {!view.inspectorVisible && <button className="grid-tool-trigger" onClick={view.onShowInspector}>{t("grid.noteProperties")}</button>}
    {view.inspectorHost && createPortal(<>
      <button className="text-button" onClick={view.onReturnToTrack}>{t("grid.backToTrack", view.layer.name)}</button>
      <SelectedNoteProperties key={note.id} score={view.layer.player.score!} note={note} region={region}
        onAudition={view.onAudition} onUpdate={(_, patch) => {
          const next = {...note, ...patch};
          onUpdate(next);
          view.onNoteParameterEdit?.(next);
        }} onRemove={onRemove}/>
    </>,view.inspectorHost)}
  </>;
}

function NoteGrid(props: PhraseGridProps) {
  const {
    layer,
    project,
    selectedNote,
    onSelectNote,
    onWrite,
    onAudition,
    instrument,
  } = props;
  const score = layer.player.score!;
  const [start, setStart] = useState(Math.floor(props.initialBeat / 4) * 4);
  const [step, setStep] = useState(0.5);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [varyVelocity, setVaryVelocity] = useState(false);
  const [octave, setOctave] = useState<TrackPitchView["octave"]>(() =>
    props.pitchView?.voiceId === instrument?.id ? props.pitchView?.octave ?? null : null);
  const pitchList = useRef<HTMLDivElement>(null);
  const pendingPitch = useRef<number | null>(null);
  const [draft, setDraft] = useState<NoteEvent>();
  const gesture = useRef<Gesture | null>(null);
  const matrix = useRef<HTMLDivElement>(null);
  const suppressClick = useRef(false);
  const editor = getPerformanceEditor(instrument);
  const namedRows = editor.layout === "lanes";
  const english = !language.interfaceLanguage().startsWith("zh");
  const rowName = (midi: number, voice: Instrument | undefined) =>
    voice ? getPerformanceEditor(voice).label(voice, midi, english) : pitchName(midi);
  const end = start + PHRASE_BEATS;
  const {
    viewport,
    offset: trackOffset,
    duration: timelineDuration,
    cue,
  } = props.timeline;
  const { scale, revealTime, from, to, frozen, viewportWidth } =
    useTrackViewport(props.timeline);
  const placement = props.timeline.placement ?? layer;
  const secondsPerBeat = beatsToSeconds(1, score.bpm) / placement.speed;
  const beatWidth = secondsPerBeat * scale;
  const signedBeatWidth = placement.reverse ? -beatWidth : beatWidth;
  const windows = trackBeatWindows(placement, trackOffset, from, to, 1 / scale);
  const cycleRef = useRef(0);
  const cycleSeconds = (layer.sourceEnd - layer.sourceStart) / layer.speed;
  const timeOf = (beat: number) =>
    scoreTimeAtBeat(layer, beat, trackOffset) +
    (layer.loop ? cycleRef.current * cycleSeconds : 0);
  const revealBeat = (beat: number) => revealTime(timeOf(beat));
  const pendingBeat = useRef<number | undefined>(props.initialBeat);
  const openingGrid = useRef(true);
  useLayoutEffect(() => {
    if (pendingBeat.current !== undefined && viewportWidth > 1) {
      if (openingGrid.current) {
        openingGrid.current = false;
        if (instrument && props.timeline.zoomForNotes(secondsPerBeat)) return;
      }
      revealBeat(pendingBeat.current);
      pendingBeat.current = undefined;
    }
  });
  const regions = useMemo(
    () => scoreRegions(score, layer.player.noiseSeed),
    [score, layer.player.noiseSeed],
  );
  const copy = useMemo(() => toolsOpen && instrument
    ? planPhraseCopy(layer, instrument.id, start, regions, project.duration)
    : undefined, [toolsOpen, instrument, layer, start, regions, project.duration]);
  function copyToNextPhrase() {
    if (!copy || copy.issue) return;
    const added = copy.duplicate(varyVelocity);
    const first = added.reduce((a, b) => a.start <= b.start ? a : b);
    onWrite([...score.notes, ...added], copy.end);
    setToolsOpen(false);
    setStart(end);
    pendingBeat.current = first.start;
    pendingPitch.current = first.midi;
    onSelectNote(first.id);
  }
  function guideBeat(note: NoteEvent, mode: Gesture["mode"] = "move") {
    if (mode === "resize") return note.start + note.duration;
    if (!layer.reverse) return note.start;
    return (
      note.start +
      (regions.get(note.id)?.playback === "one-shot" ? step : note.duration)
    );
  }
  const guideTime = draft
    ? timeOf(guideBeat(draft, gesture.current?.mode))
    : null;
  const { onGuide } = props.timeline;
  useLayoutEffect(() => {
    onGuide(guideTime);
    return () => onGuide(null);
  }, [guideTime, onGuide]);
  const selected = score.notes.find((n) => n.id === selectedNote);
  const chordAction = instrument && editor.layout === "pitch" && !placement.reverse ? getChordAction(instrument) : undefined;
  const chord = chordAction && selected && selected.instrumentId === instrument?.id
    ? chordAtNote(score.notes, selected, regions) : [];
  const editorRows = useMemo(
    () => (instrument ? editor.rows(instrument) : []),
    [editor, instrument],
  );
  const playable = useMemo(
    () => namedRows && instrument ? playableKeys(instrument, editorRows) : editorRows,
    [namedRows, instrument, editorRows],
  );
  const voiceNotes = score.notes.filter(
    (n) => n.instrumentId === instrument?.id,
  );
  const pitches = Array.from(
    new Set([...playable, ...voiceNotes.map((n) => n.midi)]),
  ).sort((a, b) => a - b);
  const octaves = namedRows ? [] : [...new Set(pitches.map(p => Math.floor(p / 12)))];
  const hasPitchView = octave === null || (octave === "used" ? voiceNotes.length > 0 : octaves.includes(octave));
  useLayoutEffect(() => {
    if (!instrument) return;
    if (!hasPitchView) {
      setOctave(null);
      return;
    }
    props.rememberPitchView({voiceId:instrument.id,octave});
  }, [instrument, octave, hasPitchView, props.rememberPitchView]);
  const keys = namedRows ? [...new Set([...editorRows, ...voiceNotes.map(n => n.midi)])]
    : (octave === null ? melodyPitchRows(pitches, voiceNotes, instrument?.id)
    : octave === "used" ? pitches.filter(p => voiceNotes.some(n => n.midi === p))
    : Array.from({length:12}, (_,i) => octave * 12 + i).filter(p => p >= pitches[0] && p <= pitches[pitches.length - 1])).reverse();
  function revealPendingPitch() {
    const list = pitchList.current;
    if (!list || pendingPitch.current === null) return;
    const row = list.querySelector<HTMLElement>(`[data-grid-pitch="${pendingPitch.current}"]`);
    if (row) {
      const delta = row.getBoundingClientRect().top - list.getBoundingClientRect().top;
      if (delta < 0 || delta + row.offsetHeight > list.clientHeight)
        list.scrollTop += delta - (list.clientHeight - row.offsetHeight) / 2;
    }
    if (row) pendingPitch.current = null;
  }
  const focusedVoice = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (focusedVoice.current !== instrument?.id) {
      focusedVoice.current = instrument?.id;
      const nearest = voiceNotes.reduce<NoteEvent | undefined>((best, n) =>
        !best || Math.abs(n.start - start) < Math.abs(best.start - start) ? n : best, undefined);
      pendingPitch.current ??= nearest?.midi ?? null;
    }
    revealPendingPitch();
  });
  function returnToMelody() {
    setOctave(null);
    const visible = voiceNotes.filter(n => windows.some(w => n.start >= w.low && n.start < w.high));
    const audibleNotes = voiceNotes.filter(n => {
      const end = regions.get(n.id)?.playback === "one-shot" ? n.start : n.start + n.duration;
      return end >= secondsToBeats(layer.sourceStart, score.bpm) && n.start < secondsToBeats(layer.sourceEnd, score.bpm);
    });
    const candidates = visible.length ? visible : audibleNotes;
    const note = candidates.find(n => n.id === selectedNote) ?? candidates.reduce<NoteEvent | undefined>(
      (best, n) => !best || Math.abs(timeOf(n.start) - cue) < Math.abs(timeOf(best.start) - cue) ? n : best, undefined);
    if (pitchList.current) pitchList.current.scrollTop = 0;
    if (note) {
      pendingPitch.current = note.midi;
      if (!visible.length) revealBeat(Math.max(note.start, secondsToBeats(layer.sourceStart, score.bpm)));
      if (octave === null) revealPendingPitch();
    }
  }
  // Keep the ruler legible at overview zoom. Note timing and drag snap retain their precision.
  const drawStep = Math.max(step, 2 ** Math.ceil(Math.log2(3 / beatWidth)));
  const columns = windows.flatMap((w) => {
    const cells = [];
    for (
      let beat = Math.floor(w.low / drawStep) * drawStep;
      beat < w.high;
      beat += drawStep
    ) {
      const span = placedSpan(w, beat, drawStep);
      if (span)
        cells.push({
          ...span,
          beat,
          cycle: w.cycle,
          key: w.cycle + ":" + beat,
          window: w,
          barNumber: gridBarNumber(w, beat, props.timeline.bpm),
          inSlot: props.emptySlot && span.left >= props.emptySlot.start - 1e-8 &&
            span.left < props.emptySlot.end - 1e-8,
        });
    }
    return cells;
  });
  const bars = columns.filter((c) => c.beat % 4 === 0);
  const showBeatTicks = beatWidth >= 30;
  const styleSpan = (span: { left: number; width: number }) => ({
    left: (span.left / timelineDuration) * 100 + "%",
    width: (span.width / timelineDuration) * 100 + "%",
  });
  const issues = score.notes.filter((n) =>
    noteCoverageIssue(
      score.instruments.find((i) => i.id === n.instrumentId),
      n,
    ),
  );
  const cursorTime = cue;
  useEffect(() => {
    if (props.follow && cursorTime >= 0 && !gesture.current)
      revealTime(cursorTime);
  }, [props.follow, cursorTime, revealTime]);
  useEffect(() => {
    gesture.current = null;
    setDraft(undefined);
    return () => {
      gesture.current = null;
    };
  }, [score]);
  function targetBar(beat: number) {
    setStart(Math.floor(beat / 4) * 4);
  }
  function reveal(note: NoteEvent) {
    if (score.instruments.some(i => i.id === note.instrumentId)) props.onSelectVoice(note.instrumentId);
    targetBar(note.start);
    revealBeat(note.start);
    setOctave(null);
    pendingPitch.current = note.midi;
    onSelectNote(note.id);
  }
  function update(note: NoteEvent, focusBeat = note.start) {
    pendingPitch.current = note.midi;
    onWrite(
      score.notes.map((n) => (n.id === note.id ? note : n)),
      note.start + note.duration,
    );
    pendingBeat.current = focusBeat;
    targetBar(note.start);
    if (!keys.includes(note.midi) || note.instrumentId !== instrument?.id)
      reveal(note);
    else onSelectNote(note.id);
  }
  function moveToRow(moved: NoteEvent, previous: NoteEvent) {
    if (namedRows && instrument) {
      const timed = {...moved, midi: previous.midi};
      return playable.includes(moved.midi) ? moveNoteToLane(instrument, timed, moved.midi) : timed;
    }
    return constrainNotePitch(instrument, moved, previous);
  }
  function applyChordAction(direction: 'ascending' | 'descending') {
    if (!chordAction || !chord.length) return;
    const played = spreadChord(chord, secondsPerBeat, chordAction, direction);
    const changed = new Map(played.map(note => [note.id, note]));
    onWrite(score.notes.map(note => changed.get(note.id) ?? note),
      Math.max(...played.map(note => note.start + note.duration)));
  }
  function remove(id: string) {
    onWrite(
      score.notes.filter((n) => n.id !== id),
      0,
    );
    onSelectNote("");
    matrix.current?.focus({ preventScroll: true });
  }
  function add(midi: number, beat: number) {
    if (
      !instrument ||
      !playable.includes(midi) ||
      score.notes.length >= MAX_SCORE_NOTES
    )
      return;
    const note = { ...padNote(instrument, midi, beat), duration: step };
    targetBar(beat);
    const phraseEnd = (Math.floor(beat / PHRASE_BEATS) + 1) * PHRASE_BEATS;
    onWrite([...score.notes, note], phraseEnd);
    onSelectNote(note.id);
    onAudition(note);
  }
  function begin(
    e: PointerEvent<HTMLButtonElement>,
    note: NoteEvent,
    mode: Gesture["mode"],
  ) {
    if (e.button !== 0 || !e.isPrimary || !matrix.current) return;
    targetBar(note.start);
    const drag: Gesture = {
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      clientX: e.clientX,
      clientY: e.clientY,
      free: e.shiftKey,
      scrollLeft: viewport.current?.scrollLeft ?? 0,
      note,
      mode,
      score,
    };
    gesture.current = drag;
    suppressClick.current = false;
    onSelectNote(note.id);
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    matrix.current.setPointerCapture(e.pointerId);
    function scrollAtEdge() {
      const el = viewport.current;
      if (gesture.current !== drag || !el) return;
      const bounds = el.getBoundingClientRect();
      if (
        Math.abs(drag.clientX - drag.x) >= 3 &&
        drag.clientY >= bounds.top &&
        drag.clientY <= bounds.bottom
      ) {
        const fromLeft = drag.clientX - bounds.left - frozen;
        const fromRight = bounds.right - drag.clientX;
        const delta =
          fromLeft < 24
            ? -Math.min(14, (24 - fromLeft) / 2)
            : fromRight < 24
              ? Math.min(14, (24 - fromRight) / 2)
              : 0;
        const previous = el.scrollLeft;
        if (delta) el.scrollLeft += delta;
        if (el.scrollLeft !== previous) setDraft(position(drag));
      }
      requestAnimationFrame(scrollAtEdge);
    }
    requestAnimationFrame(scrollAtEdge);
  }
  function position(drag: Gesture) {
    const dx =
        drag.clientX -
        drag.x +
        (viewport.current?.scrollLeft ?? 0) -
        drag.scrollLeft,
      dy = drag.clientY - drag.y;
    if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return drag.note;
    const row = document
      .elementFromPoint(drag.clientX, drag.clientY)
      ?.closest<HTMLElement>("[data-grid-pitch]");
    const midi =
      drag.mode === "move" && row && matrix.current?.contains(row)
        ? Number(row.dataset.gridPitch)
        : drag.note.midi;
    const moved = editNote(
      drag.note,
      drag.mode,
      dx / signedBeatWidth,
      midi - drag.note.midi,
      score.bpm,
      drag.free ? 0 : step,
    );
    if (!drag.free && Math.abs(dx) >= 3) {
      const edge = guideBeat(drag.note, drag.mode);
      const rawTime = timeOf(edge) + dx / scale;
      const target = props.timeline.snapOnset(rawTime, 7 / scale);
      const gridTime = timeOf(guideBeat(moved, drag.mode));
      if (
        target !== undefined &&
        Math.abs(target - rawTime) <= Math.abs(gridTime - rawTime) + 1e-8
      ) {
        const beat = ((target - timeOf(0)) * scale) / signedBeatWidth;
        if (drag.mode === "move")
          moved.start = Math.max(
            0,
            Number((beat - (edge - drag.note.start)).toFixed(9)),
          );
        else
          moved.duration = Math.max(
            0.005,
            Number((beat - moved.start).toFixed(9)),
          );
      }
    }
    if (Math.abs(dx) < 3 && drag.mode === "move") moved.start = drag.note.start;
    return moveToRow(moved, drag.note);
  }
  function finish(e: PointerEvent) {
    const drag = gesture.current;
    if (!drag || drag.pointer !== e.pointerId) return;
    gesture.current = null;
    setDraft(undefined);
    suppressClick.current = true;
    if (drag.score !== score) return;
    drag.clientX = e.clientX;
    drag.clientY = e.clientY;
    drag.free = e.shiftKey;
    const next = position(drag);
    if (
      next.start !== drag.note.start ||
      next.duration !== drag.note.duration ||
      next.midi !== drag.note.midi
    )
      update(
        next,
        drag.mode === "resize" ? next.start + next.duration : next.start,
      );
    if (!noteCoverageIssue(instrument, next)) onAudition(next);
  }
  const soundsInRange = (n: NoteEvent) =>
    n.start < end &&
    (n.start >= start ||
      (regions.get(n.id)?.playback !== "one-shot" &&
        n.start + n.duration > start));
  const notes = voiceNotes.map((n) => (draft?.id === n.id ? draft : n));
  return (
    <section
      className="phrase-workspace tree-note-editor"
      style={{ "--view-width": viewportWidth + "px", "--pitch-pan": (viewport.current?.scrollLeft ?? 0) + "px" } as CSSProperties}
    >
      <div className="inline-grid-controls" role="group" aria-label={performanceEditorText(editor, editor.scoreLabels?.open ?? "grid.open")}>
        {instrument ? (
          <DropdownMenu>
            <DropdownMenuTrigger className="grid-voice-trigger" aria-label={t("grid.instrumentMenu", instrument.name)} title={instrument.name}>
              <Music2 size={14} aria-hidden="true" /><span>{instrument.name}</span><ChevronDown size={12} aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {score.instruments.length > 1 && <>
                <DropdownMenuRadioGroup value={instrument.id} onValueChange={id => {
                  props.onSelectVoice(id);
                  setOctave(null);
                  onSelectNote("");
                }}>
                  {score.instruments.map(i => <DropdownMenuRadioItem key={i.id} value={i.id}>{i.name}</DropdownMenuRadioItem>)}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
              </>}
              <DropdownMenuItem onClick={() => props.onChoose(instrument.id, false, voiceNotes.some(soundsInRange)
                ? { start, cycleOffset: layer.loop ? cycleRef.current * cycleSeconds : 0 }
                : undefined)}>{t("phrase.changeVoice")}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => props.onChoose(instrument.id, true)}>{t("grid.editInstrument")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : <Button size="sm" variant="outline" onClick={() => props.onChoose()}>{t("add.chooseVoice")}</Button>}
        {instrument && (
          <label className="grid-step">
            {t("grid.cellSize")}
            <select value={step} onChange={e => setStep(Number(e.target.value))}>
              {[1, 0.5, 0.25, 0.125].map(n => <option key={n} value={n}>{t("grid.beats", n)}</option>)}
            </select>
          </label>
        )}
        <div className="grid-secondary-tools">
          {chordAction && chord.length > 0 && <DropdownMenu>
            <DropdownMenuTrigger className="grid-tool-trigger" title={t("grid.chordTiming", chordSpacingMs[chordAction])}>
              {t("grid.chordAction." + chordAction)}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => applyChordAction('ascending')}>{t("grid.chordAscending", chordSpacingMs[chordAction])}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => applyChordAction('descending')}>{t("grid.chordDescending", chordSpacingMs[chordAction])}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>}
          {issues.length > 0 && <Popover>
            <PopoverTrigger className="grid-warning">{t("grid.uncovered", issues.length)}</PopoverTrigger>
            <PopoverContent align="end" className="layer-tool-popover" aria-label={t("grid.uncovered", issues.length)}>
              <div className="phrase-toolbar">{issues.map(n =>
                <Button key={n.id} size="sm" variant="outline" onClick={() => reveal(n)}>
                  {rowName(n.midi, score.instruments.find(i => i.id === n.instrumentId))} · {t("grid.beatNumber", displayBeat(n.start))}
                </Button>
              )}</div>
            </PopoverContent>
          </Popover>}
          {selected && <TrackNoteInspector view={props} note={selected} region={regions.get(selected.id)}
            onUpdate={update} onRemove={remove}/>}
          <Popover open={toolsOpen} onOpenChange={open => {
            setToolsOpen(open);
            if (open) setVaryVelocity(false);
          }}>
            <PopoverTrigger className="grid-tool-trigger" aria-label={t("grid.moreTools")} title={t("grid.moreTools")}>
              <Ellipsis size={16} aria-hidden="true" />
            </PopoverTrigger>
            <PopoverContent align="end" className="layer-tool-popover" aria-label={t("grid.moreTools")}>
              {instrument && copy && <>
                <Button variant="outline" disabled={!!copy.issue} onClick={copyToNextPhrase}>{t("grid.copyNext")}</Button>
                {!copy.issue && <Field orientation="horizontal">
                  <Checkbox id="copy-phrase-velocity" checked={copy.canVary && varyVelocity}
                    disabled={!copy.canVary} onCheckedChange={setVaryVelocity} />
                  <FieldLabel htmlFor="copy-phrase-velocity">{t("grid.copyVary")}</FieldLabel>
                </Field>}
                <p className="field-help">
                  {t("grid.copyRange", instrument.name, start + 1, end, end + 1, end + PHRASE_BEATS)}
                  {copy.issue ? <><br />{t(copy.issue, MAX_SCORE_NOTES)}</>
                    : !copy.canVary ? <><br />{t("grid.copyFixed")}</>
                    : varyVelocity && <><br />{t("grid.copyVaryHint")}</>}
                </p>
              </>}
              {instrument && !props.emptySlot && canExtendScore(layer) && <Button variant="outline" onClick={() => {
                const bars = Math.floor(secondsToBeats(layer.player.duration, score.bpm) / 4 + 1e-7);
                onWrite(score.notes, (bars + 1) * 4);
              }}>{t("grid.extendBar")}</Button>}
              <ScoreTools project={project} layer={props.emptySlot ? project.inputs.find(l => l.id === layer.id)! : layer} inst={instrument}
                onVoice={props.onSelectVoice} onChange={props.onProject} />
              <details className="grid-tools">
                <summary>{t("tree.operationHelp")}</summary>
                <p className="field-help">{performanceEditorText(editor, editor.scoreLabels?.help ?? "grid.hint")}</p>
              </details>
            </PopoverContent>
          </Popover>
        </div>
        {props.emptySlot && <span className="grid-first-note" role="status">
          {t("phrases.firstNote", Number(props.emptySlot.start.toFixed(3)), Number(props.emptySlot.end.toFixed(3)))}
        </span>}
      </div>
      {instrument && (
        <div className="track-grid-body">
          <div
            ref={matrix}
            className="note-matrix"
            role="group"
            tabIndex={-1}
            aria-label={t("phrase.grid")}
            onPointerMove={(e) => {
              const g = gesture.current;
              if (g?.pointer === e.pointerId && g.score === score) {
                g.clientX = e.clientX;
                g.clientY = e.clientY;
                g.free = e.shiftKey;
                setDraft(position(g));
              }
            }}
            onPointerUp={finish}
            onPointerCancel={() => {
              gesture.current = null;
              setDraft(undefined);
            }}
            onLostPointerCapture={() => {
              gesture.current = null;
              setDraft(undefined);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape" && gesture.current) {
                gesture.current = null;
                setDraft(undefined);
                e.preventDefault();
                return;
              }
              if (e.key === "Delete" && selected && !e.repeat) {
                e.preventDefault();
                e.stopPropagation();
                remove(selected.id);
              }
            }}
          >
            <div className={`grid-ruler${showBeatTicks ? " with-beats" : ""}`}>
              <div className="grid-ruler-key">
                {namedRows && <span>{performanceEditorText(editor, editor.rowLabelKey)}</span>}
                {octaves.length > 0 && <>
                  {voiceNotes.length > 0 && <button className="melody-return" onClick={returnToMelody}>{t("grid.findNotes")}</button>}
                  <select aria-label={t("grid.pitchRange")} value={octave ?? "fit"} onChange={e => {
                    if (e.target.value === "fit") { returnToMelody(); return; }
                    setOctave(e.target.value === "used" ? "used" : Number(e.target.value));
                    if (pitchList.current) pitchList.current.scrollTop = 0;
                  }}>
                    <option value="fit">{t(voiceNotes.length ? "grid.melodyRange" : "grid.startRange")}</option>
                    <option value="used" disabled={!voiceNotes.length}>{t("grid.usedPitches")}</option>
                    {octaves.map(o => {
                      const band = pitches.filter(p => Math.floor(p / 12) === o);
                      const range = pitchName(band[0]) + "–" + pitchName(band[band.length - 1]);
                      const hits = voiceNotes.filter(n => Math.floor(n.midi / 12) === o).length;
                      return <option key={o} value={o}>{hits ? t("grid.populatedRange", range, hits) : range}</option>;
                    })}
                  </select>
                </>}
              </div>
              <div className="grid-time-scale">
                {bars.map(({ beat, cycle, key, window: w, barNumber }) => {
                  const span = placedSpan(w, beat, 4);
                  const label = t("grid.barTime", barNumber, Number((w.origin + beat * w.secondsPerBeat).toFixed(2)));
                  return (
                    span && (
                      <button
                        key={key}
                        type="button"
                        className="grid-bar-label"
                        aria-pressed={beat === start}
                        aria-label={label}
                        title={label}
                        onClick={() => {
                          cycleRef.current = cycle;
                          targetBar(beat);
                          props.onSeekTime(w.origin + beat * w.secondsPerBeat);
                        }}
                        style={styleSpan(span)}
                      >
                        {span.width * scale >= 108 ? label : span.width * scale >= 22 ? barNumber : ""}
                      </button>
                    )
                  );
                })}
                {showBeatTicks && columns.map((cell) => (
                  <button
                    key={cell.key}
                    type="button"
                    className="grid-tick"
                    data-empty-slot={cell.inSlot || undefined}
                    style={styleSpan(cell)}
                    aria-label={t("grid.seek", cell.beat + 1)}
                    onClick={() => {
                      cycleRef.current = cell.cycle;
                      targetBar(cell.beat);
                      props.onSeekTime(
                        cell.window.origin +
                          cell.beat * cell.window.secondsPerBeat,
                      );
                    }}
                  >
                    {Number.isInteger(cell.beat) && cell.width * scale >= 10
                      ? (cell.beat % 4) + 1
                      : ""}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid-pitch-list" ref={pitchList}>
            {keys.map((midi) => {
              const canPlay = playable.includes(midi);
              const name = rowName(midi, instrument);
              const rowNotes = notes
                .filter((n) => n.midi === midi)
                .sort((a, b) => a.start - b.start);
              const lanes: number[] = [];
              const blocks = rowNotes.map((note) => {
                const oneShot = regions.get(note.id)?.playback === "one-shot";
                const left = note.start;
                const right = left + (oneShot ? step : note.duration);
                let lane = lanes.findIndex((until) => until <= left);
                if (lane < 0) lane = lanes.length;
                lanes[lane] = right;
                return { note, left, right, lane, oneShot };
              });
              return (
                <div
                  key={midi}
                  className="grid-pitch-row"
                  data-grid-pitch={midi}
                >
                  <button
                    type="button"
                    className="phrase-key"
                    disabled={!canPlay}
                    aria-label={t("phrase.audition", name)}
                    title={name}
                    onClick={() => onAudition(padNote(instrument, midi, 0))}
                  >
                    <span className="grid-row-name">{name}</span>
                  </button>
                  <div
                    className="grid-lane"
                    style={{ height: Math.max(22, lanes.length * 19 + 3) }}
                  >
                    {columns.map((cell) => (
                      <button
                        type="button"
                        key={cell.key}
                        data-empty-slot={cell.inSlot || undefined}
                        className={
                          "grid-cell" +
                          (cell.beat % 4 === 0 ? " bar-start" : Number.isInteger(cell.beat) ? " beat-start" : "")
                        }
                        style={styleSpan(cell)}
                        aria-label={t(
                          "phrase.cell",
                          name,
                          cell.barNumber,
                          1 + (cell.beat % 4),
                        )}
                        disabled={
                          !canPlay || score.notes.length >= MAX_SCORE_NOTES
                        }
                        onClick={(e) => {
                          cycleRef.current = cell.cycle;
                          const r = e.currentTarget.getBoundingClientRect();
                          const fraction = e.detail
                            ? Math.min(
                                0.999999,
                                Math.max(0, (e.clientX - r.left) / r.width),
                              )
                            : 0.5;
                          const source =
                            (cell.left +
                              fraction * cell.width -
                              cell.window.origin) /
                            cell.window.secondsPerBeat;
                          add(
                            midi,
                            Math.max(
                              cell.window.low,
                              Math.floor(source / step) * step,
                            ),
                          );
                        }}
                      />
                    ))}
                    {windows.flatMap((w) =>
                      blocks.map(({ note, left, right, lane, oneShot }) => {
                        const span = placedSpan(w, left, right - left);
                        if (!span) return null;
                        const bad = !regions.get(note.id);
                        return (
                          <div
                            key={w.cycle + ":" + note.id}
                            className={
                              "grid-event" +
                              (note.id === selectedNote ? " picked" : "") +
                              (bad ? " unmapped" : "") +
                              (oneShot ? " hit" : "")
                            }
                            style={{
                              ...styleSpan(span),
                              flexDirection: layer.reverse
                                ? "row-reverse"
                                : "row",
                              top: lane * 19 + 2,
                            }}
                          >
                            <button
                              type="button"
                              className="grid-note"
                              aria-label={t(
                                "grid.note",
                                name,
                                displayBeat(note.start),
                              )}
                              aria-pressed={note.id === selectedNote}
                              title={t("grid.note", name, displayBeat(note.start))}
                              onPointerDown={(e) => {
                                cycleRef.current = w.cycle;
                                begin(e, note, "move");
                              }}
                              onClick={(e) => {
                                if (!e.detail || !suppressClick.current) {
                                  targetBar(note.start);
                                  onSelectNote(note.id);
                                  if (!bad) onAudition(note);
                                }
                                suppressClick.current = false;
                              }}
                              onKeyDown={(e) => {
                                if (
                                  ![
                                    "ArrowUp",
                                    "ArrowDown",
                                    "ArrowLeft",
                                    "ArrowRight",
                                  ].includes(e.key)
                                )
                                  return;
                                e.preventDefault();
                                const delta =
                                  e.key === "ArrowLeft"
                                    ? -step
                                    : e.key === "ArrowRight"
                                      ? step
                                      : 0;
                                const direction =
                                  e.key === "ArrowUp"
                                    ? 1
                                    : e.key === "ArrowDown"
                                      ? -1
                                      : 0;
                                const pitch = namedRows && direction
                                  ? playable[playable.indexOf(midi) - direction]
                                  : direction
                                  ? playable
                                      .filter((m) => direction * (m - midi) > 0)
                                      .sort((a, b) => direction * (a - b))[0]
                                  : midi;
                                const moved = editNote(
                                  note,
                                  "move",
                                  layer.reverse ? -delta : delta,
                                  (pitch ?? midi) - midi,
                                  score.bpm,
                                  step,
                                );
                                if (direction) moved.start = note.start;
                                update(
                                  moveToRow(moved, note),
                                );
                              }}
                            >
                              {bad ? "!" : oneShot ? (span.width * scale >= 12 ? "●" : "") : (span.width * scale >= 32 ? name : "")}
                            </button>
                            {!oneShot && right <= w.high + 0.000001 && (
                              <button
                                type="button"
                                className="grid-resize"
                                aria-label={t(
                                  "grid.resize",
                                  name,
                                  displayBeat(note.start),
                                )}
                                onPointerDown={(e) => {
                                  cycleRef.current = w.cycle;
                                  begin(e, note, "resize");
                                }}
                                onKeyDown={(e) => {
                                  if (
                                    e.key === "ArrowLeft" ||
                                    e.key === "ArrowRight"
                                  ) {
                                    e.preventDefault();
                                    const resized = editNote(
                                      note,
                                      "resize",
                                      (e.key === "ArrowLeft" ? -step : step) *
                                        (layer.reverse ? -1 : 1),
                                      0,
                                      score.bpm,
                                      step,
                                    );
                                    update(
                                      resized,
                                      resized.start + resized.duration,
                                    );
                                  }
                                }}
                              />
                            )}
                          </div>
                        );
                      }),
                    )}
                    {cursorTime >= 0 && cursorTime <= timelineDuration && (
                      <span
                        className="grid-playhead"
                        style={{
                          left: (cursorTime / timelineDuration) * 100 + "%",
                        }}
                      />
                    )}
                  </div>
                </div>
              );
            })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
