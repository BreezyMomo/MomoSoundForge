import { memo, useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { Button } from "@momo/workbench/react";
import { Copy, ListMusic, MoveHorizontal, Play, Repeat, Sparkles, Square, X } from "lucide-react";
import { barSeconds } from "./barSnap";
import { t } from "./i18n";
import type { Project } from "./model";
import { nodeKey, type NodeAddress } from "./nodeTree";
import { phraseBlocks, planEmptyPhrase, type EmptyPhraseDraft, type PhraseBars, type PhraseBlock } from "./phraseBlocks";
import {
  placeSelection, selectPhrases, shiftSelection, singlePhrase,
  type PhraseCell, type PhraseRow as Row, type PhraseSelection, type Placement,
} from "./phraseSelection";
import { inlineGroupPlacement, needsSourceTimeline, type TimeRange } from "./playerPlayback";
import { selectionRange, type PhraseRange } from "./phraseRevision";
import type { PhraseLaneProps } from "./TreeTimeline";
import "./phrase-arrangement.css";

type Target = { items: PhraseCell[]; invalid: boolean };
type Destination = { from: number; to: number; copy: boolean };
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
  onRevise: (range: PhraseRange, span: TimeRange, bars: string) => void;
  onOpenEmpty: (address: NodeAddress, draft: EmptyPhraseDraft, start: number) => void;
  onIssue: (message: string) => void;
}) {
  const { root, scope, viewPath, bpm, expanded, selectedKey, playing, ready } = props;
  const [preference, setPreference] = useState(readPreference);
  const [bars, setBars] = useState<PhraseBars>(2);
  const [selected, select] = useState<PhraseSelection>();
  const [target, setTarget] = useState<Target>();
  const rows = useMemo(() => bpm ? projectRows(root, scope, viewPath, bpm, bars) : new Map<string, Row>(),
    [root, scope, viewPath, bpm, bars]);
  const phraseMode = !!rows.size && !expanded && (preference ?? scope.inputs.length > 1);
  const selection = useMemo(() => {
    if (!selected || !phraseMode || selected.owner !== selectedKey) return;
    if (selected.items.every(({ key, bar }) => rows.get(key)?.blocks[bar / bars]?.noteCount)) return selected;
  }, [selected, phraseMode, selectedKey, rows, bars]);
  const placing = selection?.placing;
  useEffect(() => {
    if (!selection && selected) select(undefined);
  }, [selection, selected]);
  useEffect(() => setTarget(undefined), [rows, selection]);
  useEffect(() => {
    if (!placing) return;
    function cancel(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      select(prev => prev && { ...prev, placing: undefined });
    }
    window.addEventListener("keydown", cancel, true);
    return () => window.removeEventListener("keydown", cancel, true);
  }, [placing]);
  const onPhraseMode = (value: boolean) => {
    props.onMode();
    select(undefined);
    setPreference(value);
    try { localStorage.setItem(preferenceKey, value ? "phrases" : "tracks"); }
    catch { /* Keep the session choice. */ }
  };
  const blocks = selection?.items.map(({ key, bar }) => rows.get(key)!.blocks[bar / bars]!) ?? [];
  const block = blocks[0];
  const multiple = blocks.length > 1;
  const issue = blocks.find(item => item.issue)?.issue;
  const left = Math.min(...blocks.map(item => item.barIndex));
  const right = Math.max(...blocks.map(item => item.barIndex)) + bars;
  const selectionSpan = () => ({
    start: Math.min(...blocks.map(item => item.start)), end: Math.max(...blocks.map(item => item.end)),
  });
  // A replacement must never span an unselected gap, even in a Ctrl-click selection.
  const lane = selection && rows.get(selection.owner)?.track;
  const continuous = selection?.items.every(item => item.key === selection.owner) && blocks.length * bars === right - left;
  const revisionRange = lane && (!issue || issue === "phraseBlock.loop") && !placing && continuous
    ? selectionRange(root, lane.address, lane.offset, selectionSpan()) : undefined;
  const protection = issue === "phraseBlock.loop"
    ? (revisionRange ? "phraseRev.allPasses" : "phraseRev.selectLoop") : issue;
  function place(source: PhraseSelection, delta: number, mode: Placement) {
    if (!bpm) return;
    try {
      const plan = placeSelection(root, rows, source.items, delta, mode, true);
      if (plan.issue) return props.onIssue(plan.issue);
      const destination = shiftSelection(source, delta);
      const indices = destination.items.map(item => item.bar);
      const step = barSeconds(bpm);
      props.onCommit(plan.next, {
        start: Math.min(...indices) * step, end: (Math.max(...indices) + bars) * step,
      });
      select(destination);
    } catch (error) {
      props.onIssue(error instanceof Error ? error.message : "error.project");
    }
  }
  function open(row: Row, slot: PhraseBlock) {
    if (slot.noteCount) return props.onOpenNotes(row.track.address, slot.beat);
    const draft = planEmptyPhrase(row.track, slot.barIndex);
    if (draft.issue) return props.onIssue(draft.issue);
    props.onOpenEmpty(row.track.address, draft, slot.start);
  }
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
      {selection && block ? <>
        <strong title={position(left, right - left)}>{multiple ? t("phrases.count", blocks.length)
          : position(block.barIndex, bars)}</strong>
        {placing ? <>
          <span className="phrase-hint">{t(placing === "move" ? "phrases.moveTarget" : "phrases.target")}</span>
          <Button size="sm" variant="outline" onClick={() => select({ ...selection, placing: undefined })}>
            {t("action.cancel")}
          </Button>
        </> : <>
          <Button size="sm" variant="ghost" disabled={!ready} onClick={() => props.onPlay(selectionSpan())}>
            {playing ? <Square size={14}/> : <Play size={14}/>}{t(playing ? "action.stop" : multiple ? "phrases.playRange" : "phrases.play")}
          </Button>
          {revisionRange && <Button size="sm" variant="ghost" disabled={!ready}
            onClick={() => props.onRevise(revisionRange, selectionSpan(), position(left, right - left))}>
            <Sparkles size={14}/>{t("phraseRev.open")}
          </Button>}
          {protection ? <span className="phrase-hint" title={t(protection)}>{t(protection)}</span> : <>
            {!continuous && <span className="phrase-hint">{t("phraseRev.contiguous")}</span>}
            <Button size="sm" variant="ghost" onClick={() => select({ ...selection, placing: "copy" })}>
              <Copy size={14}/>{t("phrases.copy")}
            </Button>
            {multiple && <Button size="sm" variant="ghost" onClick={() => select({ ...selection, placing: "move" })}>
              <MoveHorizontal size={14}/>{t("phrases.move")}
            </Button>}
            <Button size="sm" variant="ghost" onClick={() => place(selection, right - left, "copy")}>
              <Repeat size={14}/>{t("phrases.repeat")}
            </Button>
          </>}
          {multiple ? <Button size="icon-sm" variant="ghost" aria-label={t("phrases.clear")} title={t("phrases.clear")}
            onClick={() => select(undefined)}><X size={14}/></Button>
            : <Button size="sm" variant="ghost" onClick={() => open(rows.get(selection.items[0].key)!, block)}>
              <ListMusic size={14}/>{t("phrases.edit")}
            </Button>}
        </>}
      </> : <span className="phrase-hint">{t("phrases.tip")}</span>}
    </div>
  );
  function renderPhraseLane(lane: PhraseLaneProps) {
    const key = nodeKey(lane.address);
    const row = rows.get(key);
    if (!row) return null;
    const active = new Set(selection?.items.filter(item => item.key === key).map(item => item.bar));
    const targets = new Set(target?.items.filter(item => item.key === key).map(item => item.bar));
    function activate() {
      lane.onSelect({ ctrlKey: false, shiftKey: false, metaKey: false });
    }
    function drag({ from, to, copy }: Destination, commit: boolean) {
      const source = active.has(from) && selection ? selection : singlePhrase({ key, bar: from });
      const mode = copy ? "copy" : "move";
      const delta = to - from;
      if (commit) {
        if (source !== selection) activate();
        return place(source, delta, mode);
      }
      const plan = placeSelection(root, rows, source.items, delta, mode, false);
      setTarget({ items: shiftSelection(source, delta).items, invalid: !!plan.issue });
    }
    return <PhraseLane row={row} lane={lane} active={active}
      placing={!!placing} onOpen={slot => open(row, slot)}
      targets={targets} invalid={!!target?.invalid}
      onDrag={drag} clearTarget={() => setTarget(undefined)} onSelect={(slot, event) => {
        if (selection && placing) {
          if (!active.size) return props.onIssue("phrases.selectTrack");
          return place(selection, slot.barIndex - Math.min(...active), placing);
        }
        const toggle = event.ctrlKey || event.metaKey;
        if (!slot.noteCount && (toggle || event.shiftKey)) return;
        activate();
        props.onSeek(slot.start);
        select(slot.noteCount ? selectPhrases(selection, { key, bar: slot.barIndex }, row, toggle, event.shiftKey) : undefined);
      }}/>;
  }
  return { phraseMode, onPhraseMode: rows.size ? onPhraseMode : undefined, renderPhraseLane, toolbar, revisionRange,
    selectedBlock: !multiple && selection?.items[0].key === selectedKey ? block : undefined };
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

function PhraseLane({ row, lane, active, targets, invalid, placing, onOpen, onDrag, clearTarget, onSelect }: {
  row: Row; lane: PhraseLaneProps; active: Set<number>; targets: Set<number>; invalid: boolean; placing: boolean;
  onOpen: (slot: PhraseBlock) => void;
  onDrag: (to: Destination, commit: boolean) => void; clearTarget: () => void;
  onSelect: (block: PhraseBlock, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const { blocks, track } = row;
  const bars = track.bars ?? 2;
  const drag = useRef<{ x: number; pointer: number; from: number; moving: boolean } | undefined>(undefined);
  const suppressClick = useRef(false);
  const hover = useRef<Destination | undefined>(undefined);
  function clear() {
    drag.current = undefined;
    hover.current = undefined;
    clearTarget();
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
    return { from: held.from, to: bar, copy: event.metaKey || event.ctrlKey };
  }
  return <>{blocks.map(block => {
    const { barIndex: bar, noteCount } = block;
    const selected = active.has(bar);
    const label = t(noteCount ? "phrases.notes" : "phrases.empty", lane.layer.name, position(bar, bars), noteCount);
    return <button type="button" key={bar} className="phrase-block" data-bar={bar + 1}
      data-empty={!noteCount || undefined} data-place={!!active.size && placing && !noteCount || undefined}
      data-target={targets.has(bar) ? (invalid ? "invalid" : "valid") : undefined}
      data-protected={!!block.issue || undefined}
      style={{ left: `${block.start / lane.duration * 100}%`, width: `${(block.end - block.start) / lane.duration * 100}%` }}
      aria-label={label} aria-pressed={selected}
      title={label + " · " + t(block.issue ?? (noteCount ? "phrases.tip" : "phrases.newHint"))}
      onPointerDown={event => {
        suppressClick.current = false;
        if (event.button !== 0 || !event.isPrimary || !noteCount || block.issue || placing) return;
        drag.current = { pointer: event.pointerId, x: event.clientX, from: bar, moving: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        const to = target(event);
        if (!to) {
          if (hover.current) {
            hover.current = undefined;
            clearTarget();
          }
          return;
        }
        if (hover.current?.to === to.to && hover.current.copy === to.copy) return;
        hover.current = to;
        onDrag(to, false);
      }}
      onPointerUp={event => {
        if (event.pointerId !== drag.current?.pointer) return;
        const to = target(event);
        suppressClick.current = !!drag.current?.moving;
        clear();
        if (to) onDrag(to, true);
      }}
      onPointerCancel={clear} onLostPointerCapture={clear}
      onClick={event => {
        event.stopPropagation();
        if (event.detail && suppressClick.current) return;
        onSelect(block, event);
      }}
      onDoubleClick={event => {
        event.stopPropagation();
        if (!suppressClick.current && !placing && !event.ctrlKey && !event.metaKey && !event.shiftKey) onOpen(block);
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
        } else if (event.key === "Enter" && !placing) {
          event.preventDefault();
          onOpen(block);
        }
      }}>
      {!!noteCount && <NoteShape block={block}/>}
    </button>;
  })}</>;
}
