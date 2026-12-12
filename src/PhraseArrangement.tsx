import { memo, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { Button } from "@momo/workbench/react";
import { Copy, ListMusic, Play, Repeat, Square } from "lucide-react";
import { barSeconds } from "./barSnap";
import { t } from "./i18n";
import type { Project } from "./model";
import { nodeKey, type NodeAddress } from "./nodeTree";
import { phraseBlocks, planPhraseBlock, type PhraseBars, type PhraseBlock, type PhraseTrack } from "./phraseBlocks";
import { inlineGroupPlacement, needsSourceTimeline, type TimeRange } from "./playerPlayback";
import type { PhraseLaneProps } from "./TreeTimeline";
import "./phrase-arrangement.css";

type Row = { track: PhraseTrack; blocks: PhraseBlock[] };
type Selection = { key: string; bar: number; copying?: boolean };
type Place = (row: Row, from: number, to: number, copy: boolean) => void;
const preferenceKey = "momo-sound-forge:phrases:v1";

function readPreference() {
  try {
    const value = localStorage.getItem(preferenceKey);
    if (value === "tracks" || value === "phrases") return value === "phrases";
  } catch { /* Private browsing may disallow preferences. */ }
}

function position(bar: number, bars: number) {
  return bars === 1 ? t("phrases.position", bar + 1) : t("phrases.span", bar + 1, bar + bars);
}

/** Reuse the same projection for the action strip and all lanes during playback. */
function projectRows(root: Project, scope: Project, viewPath: string[], bpm: number, bars: PhraseBars) {
  const rows = new Map<string, Row>();
  function visit(parent: Project, path: string[], offset: number, audible?: TimeRange) {
    for (const layer of parent.inputs) {
      const address = { path, id: layer.id };
      if (layer.player.score?.instruments.length) {
        const track = { project: root, address, offset, audible, duration: scope.duration, viewPath, bpm, bars };
        const blocks = phraseBlocks(track);
        if (blocks.length) rows.set(nodeKey(address), { track, blocks });
      } else if (layer.player.mix && !needsSourceTimeline(layer)) {
        const child = inlineGroupPlacement(layer, offset, audible);
        visit(layer.player.mix, [...path, layer.id], child.offset, child.audible);
      }
    }
  }
  visit(scope, viewPath, 0);
  return rows;
}

export function usePhraseArrangement(props: {
  root: Project; scope: Project; viewPath: string[]; bpm?: number; expanded: boolean;
  selectedKey?: string; playing: boolean; ready: boolean;
  onStop: () => void; onMode: () => void; onSeek: (seconds: number) => void;
  onCommit: (next: Project, target: TimeRange) => void;
  onPlay: (range: TimeRange) => void; onOpenNotes: (address: NodeAddress, beat: number) => void;
  onIssue: (message: string) => void;
}) {
  const { root, scope, viewPath, bpm, expanded, selectedKey, playing, ready } = props;
  const [preference, setPreference] = useState(readPreference);
  const [bars, setBars] = useState<PhraseBars>(2);
  const [selection, select] = useState<Selection>();
  const rows = useMemo(() => bpm ? projectRows(root, scope, viewPath, bpm, bars) : undefined,
    [root, scope, viewPath, bpm, bars]);
  const phraseMode = !!rows?.size && !expanded && (preference ?? scope.inputs.length > 1);
  const row = phraseMode && selection && selection.key === selectedKey ? rows?.get(selection.key) : undefined;
  const block = selection && row?.blocks[selection.bar / bars];
  const copying = !!block?.noteCount && selection?.copying;
  useEffect(() => {
    if (selection && !block?.noteCount) select(undefined);
  }, [selection, block, row]);
  useEffect(() => {
    if (!copying) return;
    function cancel(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      select(prev => prev && { ...prev, copying: false });
    }
    window.addEventListener("keydown", cancel, true);
    return () => window.removeEventListener("keydown", cancel, true);
  }, [copying]);
  const onPhraseMode = (value: boolean) => {
    props.onMode();
    select(undefined);
    setPreference(value);
    try { localStorage.setItem(preferenceKey, value ? "phrases" : "tracks"); }
    catch { /* Keep the session choice. */ }
  };
  const place: Place = (fromRow, from, to, copy) => {
    const { track } = fromRow;
    const plan = planPhraseBlock(track, from, to, copy ? "copy" : "move");
    if (plan.issue) return props.onIssue(plan.issue);
    try {
      const step = barSeconds(track.bpm);
      props.onCommit(plan.apply(), { start: to * step, end: (to + bars) * step });
      select({ key: nodeKey(track.address), bar: to });
    } catch (error) {
      props.onIssue(error instanceof Error ? error.message : "error.project");
    }
  };
  const toolbar = phraseMode && (
    <div className="phrase-actions">
      <div className="phrase-sizes" role="group" aria-label={t("phrases.size")}>
        {([1, 2, 4] as const).map(size =>
          <Button key={size} size="sm" variant={size === bars ? "secondary" : "ghost"}
            aria-pressed={bars === size} onClick={() => {
              if (size === bars) return;
              if (playing) props.onStop();
              setBars(size);
              select(undefined);
            }}>{size === 1 ? t("phrases.one") : t("phrases.bars", size)}</Button>)}
      </div>
      {row && block && selection && block.noteCount ? <>
        <strong>{position(block.barIndex, bars)}</strong>
        {copying ? <>
          <span className="phrase-hint">{t("phrases.target")}</span>
          <Button size="sm" variant="outline" onClick={() => select({ ...selection, copying: false })}>
            {t("action.cancel")}
          </Button>
        </> : <>
          <Button size="sm" variant="ghost" disabled={!ready} onClick={() => props.onPlay(block)}>
            {playing ? <Square size={14}/> : <Play size={14}/>}{t(playing ? "action.stop" : "phrases.play")}
          </Button>
          {block.issue ? <span className="phrase-hint" title={t(block.issue)}>{t(block.issue)}</span> : <>
            <Button size="sm" variant="ghost" onClick={() => select({ ...selection, copying: true })}>
              <Copy size={14}/>{t("phrases.copy")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => place(row, block.barIndex, block.barIndex + bars, true)}>
              <Repeat size={14}/>{t("phrases.repeat")}
            </Button>
          </>}
          <Button size="sm" variant="ghost" onClick={() => props.onOpenNotes(row.track.address, block.beat)}>
            <ListMusic size={14}/>{t("phrases.edit")}
          </Button>
        </>}
      </> : <span className="phrase-hint">{t("phrases.tip")}</span>}
    </div>
  );
  function renderPhraseLane(lane: PhraseLaneProps) {
    const key = nodeKey(lane.address);
    const laneRow = rows?.get(key);
    if (!laneRow) return null;
    return <PhraseLane row={laneRow} lane={lane} active={laneRow === row ? selection : undefined}
      onPlace={place} onSelect={slot => {
        if (copying && block && row) {
          if (row !== laneRow) return props.onIssue("phrases.target");
          return place(row, block.barIndex, slot.barIndex, true);
        }
        lane.onSelect({ ctrlKey: false, shiftKey: false, metaKey: false });
        props.onSeek(slot.start);
        select(slot.noteCount ? { key, bar: slot.barIndex } : undefined);
      }}/>;
  }
  return { phraseMode, onPhraseMode: rows?.size ? onPhraseMode : undefined, renderPhraseLane, toolbar,
    selectedBlock: block?.noteCount ? block : undefined };
}

const NoteShape = memo(function NoteShape({ block }: { block: PhraseBlock }) {
  const pitches = block.notes.map(note => note.midi);
  const low = Math.min(...pitches), high = Math.max(...pitches);
  const span = block.end - block.start;
  return <svg aria-hidden="true" viewBox="0 0 100 24" preserveAspectRatio="none">
    {block.notes.map((note, index) => <rect key={index} rx=".8"
      x={(note.start - block.start) * 100 / span}
      y={10 + ((high + low) / 2 - note.midi) * 18 / Math.max(5, high - low)}
      width={Math.max(2, (note.end - note.start) * 100 / span - .75)} height="3.5"/>)}
  </svg>;
});

function PhraseLane({ row, lane, active, onPlace, onSelect }: {
  row: Row; lane: PhraseLaneProps; active?: Selection;
  onPlace: Place; onSelect: (block: PhraseBlock) => void;
}) {
  const { blocks, track } = row;
  const bars = track.bars ?? 2;
  const drag = useRef<{ x: number; pointer: number; from: number; moving: boolean } | undefined>(undefined);
  const suppressClick = useRef(false);
  const [hover, setHover] = useState<{ bar: number; copy: boolean; invalid: boolean }>();
  function clear() {
    drag.current = undefined;
    setHover(undefined);
  }
  function target(event: PointerEvent<HTMLButtonElement>) {
    const held = drag.current;
    if (!held || event.pointerId !== held.pointer) return;
    const dx = event.clientX - held.x;
    if (!held.moving && Math.abs(dx) < 4) return;
    held.moving = true;
    const bounds = event.currentTarget.parentElement!.getBoundingClientRect();
    const slotWidth = bounds.width * bars * barSeconds(lane.bpm) / lane.duration;
    const bar = held.from + Math.round(dx / slotWidth) * bars;
    if (event.clientY < bounds.top - 8 || event.clientY > bounds.bottom + 8 ||
        bar < 0 || bar / bars >= blocks.length || bar === held.from) return;
    return { bar, copy: event.metaKey || event.ctrlKey };
  }
  return <>{blocks.map(block => {
    const { barIndex: bar, noteCount } = block;
    const selected = active?.bar === bar;
    const label = t(noteCount ? "phrases.notes" : "phrases.empty", lane.layer.name, position(bar, bars), noteCount);
    return <button type="button" key={bar} className="phrase-block" data-bar={bar + 1}
      data-empty={!noteCount || undefined} data-place={active?.copying && !noteCount || undefined}
      data-target={hover?.bar === bar ? (hover.invalid ? "invalid" : "valid") : undefined}
      data-protected={!!block.issue || undefined}
      style={{ left: `${block.start / lane.duration * 100}%`, width: `${(block.end - block.start) / lane.duration * 100}%` }}
      aria-label={label} aria-pressed={selected}
      title={block.issue ? label + " · " + t(block.issue) : label}
      onPointerDown={event => {
        suppressClick.current = false;
        if (event.button !== 0 || !event.isPrimary || !noteCount || block.issue || active?.copying) return;
        drag.current = { pointer: event.pointerId, x: event.clientX, from: bar, moving: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        const to = target(event);
        if (!to) {
          if (hover) setHover(undefined);
          return;
        }
        if (hover?.bar === to.bar && hover.copy === to.copy) return;
        const plan = planPhraseBlock(track, bar, to.bar, to.copy ? "copy" : "move");
        setHover({ ...to, invalid: !!plan.issue });
      }}
      onPointerUp={event => {
        if (event.pointerId !== drag.current?.pointer) return;
        const to = target(event);
        suppressClick.current = !!drag.current?.moving;
        clear();
        if (to) {
          lane.onSelect({ ctrlKey: false, shiftKey: false, metaKey: false });
          onPlace(row, bar, to.bar, to.copy);
        }
      }}
      onPointerCancel={clear} onLostPointerCapture={clear}
      onClick={event => {
        event.stopPropagation();
        if (event.detail && suppressClick.current) return;
        onSelect(block);
      }}
      onDoubleClick={event => {
        event.stopPropagation();
        if (!suppressClick.current && !active?.copying && noteCount) lane.onOpenNotes(block.beat);
      }}
      onKeyDown={event => {
        if (event.key === "Escape" && drag.current) {
          event.preventDefault();
          suppressClick.current = true;
          clear();
        } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          const sibling = event.key === "ArrowLeft" ? event.currentTarget.previousElementSibling : event.currentTarget.nextElementSibling;
          if (sibling instanceof HTMLButtonElement) sibling.focus();
        } else if (event.key === "Enter" && noteCount && !active?.copying) {
          event.preventDefault();
          lane.onOpenNotes(block.beat);
        }
      }}>
      {!!noteCount && <NoteShape block={block}/>}
    </button>;
  })}</>;
}
