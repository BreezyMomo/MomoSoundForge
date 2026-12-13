import { useTimelineNavigation } from './useTimelineNavigation';
import { inlineGroupPlacement, needsSourceTimeline, type TimeRange } from "./playerPlayback";
import type { LayerPatch } from "./model";
import { boundControl, PARAMS } from "./advanced";
import { GainCurveControl } from "./Inspector";
import { barSeconds } from "./barSnap";
import { trackHues, trackTitle, type TrackHeight } from "./trackLayout";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent,
  DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, WorkbenchSlider,
} from "@momo/workbench/react";
import type { TimelineTools } from "./LayerToolbar";
import type { TrackTimeline } from "./useTrackViewport";
import { nearestTrackOnset } from "./trackGridTime";
import {
  ChevronDown,
  ChevronRight,
  Activity,
  AudioWaveform,
  Drum,
  Folder,
  Music2,
  Play,
  Square,
  GripVertical,
  Lock,
  Ellipsis,
  Trash2,
} from "lucide-react";
import type { PlayerInput, Project, RenderResult } from "./model";
import { useNodeReorder } from "./useNodeReorder";
import { nodeKey, nodeParent, type NodeAddress } from "./nodeTree";
import { PlayheadTimeline } from "./PlayheadTimeline";
import { boundedSelection } from "./timeline";
import { TimelineClip } from "./TimelineClip";
import { t } from "./i18n";
import { isFoleyScene } from "./foleyParameters";
import { isWaterScene } from "./waterParameters";
import { getPerformanceEditor, performanceEditorText } from "./performanceEditors";
import "./node-tree.css";
import "./track-layout.css";

type SelectionModifiers = { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean };

/** Row positions use seconds on the visible ruler. Offset only includes parent groups. */
export type PhraseLaneProps = {
  layer: PlayerInput;
  address: NodeAddress;
  parent: Project;
  offset: number;
  audible?: TimeRange;
  duration: number;
  cue: number;
  bpm: number;
  snap: boolean;
  chosen: boolean;
  viewport: RefObject<HTMLDivElement | null>;
  onSelect: (event?: SelectionModifiers) => void;
  onOpenNotes: (beat?: number) => void;
};

function TrackGain({ layer, parent, onChange }: {
  layer: PlayerInput;
  parent: Project;
  onChange: (patch: LayerPatch) => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const driver = boundControl(parent, layer.id, "gain");
  if (driver) {
    const description = `${t("prop.volume")} · ${t("pro.controlled", driver.name)}`;
    return <span className="track-gain track-gain-driven" title={description} role="img" aria-label={description}>
      <Lock size={11} aria-hidden="true" /><span>{t("track.macro")}</span>
    </span>;
  }
  if (layer.automation?.gain?.length)
    return <GainCurveControl compact name={layer.name} automation={layer.automation}
      onChange={automation => onChange({ automation })} />;

  const label = t("track.volume", layer.name);
  const percent = Math.round(layer.gain * 100);
  const display = draft ?? percent;
  return <div className="track-gain" title={`${t("prop.volume")} · ${display}%`}>
    <WorkbenchSlider label={label} value={display} min={PARAMS.gain[0] * 100} max={PARAMS.gain[1] * 100}
      step={1} onValueChange={setDraft} onValueCommit={value => {
        setDraft(null);
        if (value !== percent) onChange({ gain: value / 100 });
      }} />
    <span aria-hidden="true">{display}%</span>
  </div>;
}

export function TreeTimeline({
  root,
  viewPath = [],
  selected,
  ids,
  result,
  ready,
  beforeKey,
  cue,
  duration,
  trackHeight = "normal",
  focused = false,
  bpm,
  phraseMode = false,
  renderPhraseLane,
  zoom,
  onZoom,
  playing,
  onSelect,
  onClearSelection,
  onDeleteSelection,
  onDeleteNode,
  onPatch,
  onMove,
  onPreview,
  onOpenNotes,
  expandedTrack, onCollapseNotes, renderNotes,
  onBegin,
  onTiming,
  snap,
  onSeekStart,
  onSeek,
  onSeekEnd,
  renderAdd,
  onChooseNoteVoice,
  renderToolbar,
  masterTrack,
  emptyState,
}: {
  root: Project;
  viewPath?: string[];
  selected: NodeAddress;
  ids: string[];
  result: RenderResult | null;
  ready: boolean;
  beforeKey?: string;
  cue: number;
  duration: number;
  trackHeight?: TrackHeight;
  bpm?: number;
  phraseMode?: boolean;
  renderPhraseLane?: (props: PhraseLaneProps) => ReactNode;
  zoom: number;
  onZoom: (value: number) => void;
  playing: string | null;
  onSelect: (address: NodeAddress, event?: SelectionModifiers) => void;
  onPatch: (address: NodeAddress, patch: LayerPatch) => void;
  onClearSelection: () => void;
  onDeleteSelection: () => void;
  onDeleteNode: (address: NodeAddress) => void;
  onMove: (
    path: string[],
    ids: string[],
    target: string[],
    before?: string,
  ) => void;
  snap: boolean;
  onTiming: (address: NodeAddress, patch: LayerPatch, editDuration: number) => void;
  onSeekStart: () => void;
  onSeek: (time: number) => void;
  onSeekEnd: (time: number) => void;
  onPreview: (address: NodeAddress) => void;
  onOpenNotes: (address: NodeAddress, beat?: number) => void;
  expandedTrack: string;
  focused?: boolean;
  onCollapseNotes: () => void;
  renderNotes: (timeline: TrackTimeline) => ReactNode;
  onBegin: () => void;
  renderAdd: (path: string[], groupName: string) => ReactNode;
  onChooseNoteVoice: (address: NodeAddress) => void;
  renderToolbar: (tools: TimelineTools) => ReactNode;
  masterTrack?: ReactNode;
  emptyState?: ReactNode;
}) {
  const navigation = useTimelineNavigation(zoom, Math.max(8, Math.ceil(duration / 2)), onZoom);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const treeRef = useRef<HTMLDivElement>(null);
  const [guideTime, setGuideTime] = useState<number | null>(null);
  const selectedKey = nodeKey(selected);
  const musicTempo = bpm && Number.isFinite(bpm) && bpm > 0 ? bpm : undefined;
  const showPhrases = phraseMode && !expandedTrack && !!musicTempo;
  const automaticZoom = useRef<number | null>(null);
  useEffect(() => {
    if (expandedTrack || automaticZoom.current === null) return;
    if (zoom === automaticZoom.current) onZoom(1);
    automaticZoom.current = null;
  }, [expandedTrack, zoom, onZoom]);
  useEffect(() => {
    if (!expandedTrack) return;
    const frame = requestAnimationFrame(() => {
      const viewport = navigation.viewport.current;
      const row = treeRef.current?.querySelector<HTMLElement>(".tree-note-editor")?.closest<HTMLElement>(".layer-row");
      if (!row || !viewport) return;
      const left = viewport.scrollLeft;
      row.scrollIntoView({block:"start",inline:"nearest"});
      viewport.scrollLeft = left;
    });
    return () => cancelAnimationFrame(frame);
  }, [expandedTrack,navigation.viewport]);
  useEffect(() => {
    setClosed(previous => {
      const next = new Set(previous);
      for (let i = 1; i <= selected.path.length; i++) next.delete(JSON.stringify(selected.path.slice(0, i)));
      return next.size === previous.size ? previous : next;
    });
    const frame = requestAnimationFrame(() => {
      const row = Array.from(treeRef.current?.querySelectorAll<HTMLElement>('[data-node-address]') ?? [])
        .find(element => element.dataset.nodeAddress === selectedKey);
      row?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedKey]);
  const reorder = useNodeReorder(
    root,
    (path, moving, target, before) => {
      setClosed((previous) => {
        const next = new Set(previous);
        for (let i = 1; i <= target.length; i++)
          next.delete(JSON.stringify(target.slice(0, i)));
        return next;
      });
      onMove(path, moving, target, before);
    },
    onBegin,
  );
  const [draft, setDraft] = useState<{
    path: string[];
    inputs: PlayerInput[];
  } | null>(null);
  const rows: {
    layer: PlayerInput;
    address: NodeAddress;
    offset: number;
    parent: Project;
    hue: number;
    placement?: PlayerInput;
    audible?: TimeRange;
  }[] = [];
  const groups: {
    path: string[];
    name: string;
  }[] = [{ path: [], name: t("tree.root") }];
  const collect = (
    p: Project,
    path: string[] = [],
    offset = 0,
    shown = true,
    prefix = "",
    audible?: TimeRange,
  ) => {
    const draftInputs = draft && JSON.stringify(path) === JSON.stringify(draft.path) ? draft.inputs : undefined;
    const hues = trackHues(p.inputs);
    for (const layer of p.inputs) {
      const address = { path, id: layer.id },
        key = nodeKey(address);
      const placement = draftInputs?.find(input => input.id === layer.id);
      if (shown) rows.push({ layer, address, offset, parent: p, placement, audible, hue: hues.get(layer.id)! });
      if (layer.player.mix) {
        groups.push({
          path: [...path, layer.id],
          name: `${prefix}${layer.name}`,
        });
        const child = inlineGroupPlacement(placement ?? layer, offset, audible);
        collect(
          layer.player.mix,
          [...path, layer.id],
          child.offset,
          shown && !closed.has(key) && !needsSourceTimeline(layer),
          `${prefix}${layer.name} / `,
          child.audible,
        );
      }
    }
  };
  collect(nodeParent(root, viewPath), viewPath);
  const selectionAt = (path: string[]) =>
    JSON.stringify(path) === JSON.stringify(selected.path);
  return (
    <div
      className="node-tree"
      data-track-height={trackHeight}
      ref={treeRef}
      onKeyDown={(event) => {
        if (
          event.key === "Delete" &&
          !showPhrases &&
          !event.defaultPrevented &&
          !event.repeat &&
          !event.nativeEvent.isComposing &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          !event.shiftKey &&
          !reorder.active &&
          ids.length &&
          !(event.target as HTMLElement).closest(
            'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="combobox"], [role="listbox"], [role="dialog"], [role="menu"], .track-note-inspector, .track-quick-actions, .note-roll, .tree-note-editor, .tree-note-toggle',
          )
        ) {
          event.preventDefault();
          event.stopPropagation();
          onDeleteSelection();
          return;
        }
        if (
          event.key === "Escape" &&
          !focused &&
          (!showPhrases || ids.length > 0) &&
          !event.defaultPrevented &&
          !reorder.active &&
          !(event.target as HTMLElement).closest(
            'input, textarea, select, [role="combobox"], [role="dialog"], [role="menu"], .tree-note-editor',
          )
        ) {
          event.preventDefault();
          onClearSelection();
        }
      }}
    >
      {reorder.active &&
        createPortal(
          <div
            className="node-drag-ghost"
            style={{ left: reorder.active.x + 12, top: reorder.active.y + 12 }}
            aria-hidden="true"
          >
            <GripVertical size={14} />
            {reorder.active.name}
          </div>,
          document.body,
        )}
      {renderToolbar({
        groups,
        bpm: musicTempo,
        handMode: navigation.hand,
        onHandMode: navigation.setHand,
        onZoomView: navigation.zoomAt,
      })}
      <div className={`timeline-scroll timeline-navigation ${navigation.hand ? "is-hand-mode" : ""} ${navigation.panning ? "is-panning" : ""}`} ref={navigation.viewport} tabIndex={0} role="region" aria-label={t("timeline.navigation")} {...navigation.events}>
        <div
          className="layer-list"
          data-bar-grid={musicTempo ? true : undefined}
          style={{
            width: `${zoom * 100}%`,
            "--track-bar-width": musicTempo ? `${barSeconds(musicTempo) / duration * 100}%` : undefined,
          } as CSSProperties}
          role="tree"
          aria-label={t("tree.title")}
        >
          <div className="tree-row tree-ruler">
            <span className="tree-frozen-identity track-time-unit" aria-hidden="true">
              {musicTempo && t("track.time")}
            </span>
            <PlayheadTimeline
              compact
              bpm={musicTempo}
              duration={duration}
              position={cue}
              disabled={!ready}
              version={root}
              onSeekStart={onSeekStart}
              onSeek={onSeek}
              onSeekEnd={onSeekEnd}
            />
          </div>
          {!viewPath.length && masterTrack}
          {!viewPath.length && !!root.videoReference?.markers.length && (
            <div className="tree-row">
              <span className="tree-frozen-identity" aria-hidden="true" />
              <div className="tree-marker-strip">
                {root.videoReference.markers
                  .filter((m) => m.time <= duration)
                  .map((m) => (
                    <button
                      key={m.id}
                      style={{ left: `${(m.time / duration) * 100}%` }}
                      title={`${m.name} · ${m.time.toFixed(3)} s`}
                      onClick={() => {
                        onSeekStart();
                        onSeek(m.time);
                        onSeekEnd(m.time);
                      }}
                    >
                      {m.name}
                    </button>
                  ))}
              </div>
            </div>
          )}
          {rows.map(({ layer, address, offset, parent, placement, audible, hue }) => {
            const key = nodeKey(address),
              group = layer.player.type === "composition";
            const chosen = selectionAt(address.path) && ids.includes(layer.id);
            const voices = layer.player.score?.instruments;
            const mode = voices?.length === 1 ? getPerformanceEditor(voices[0]) : undefined;
            const scoreLabels = mode?.scoreLabels;
            const TrackIcon = group ? Folder : layer.player.type === "sample" ? AudioWaveform
              : layer.player.type === "instrument" ? mode?.authoring === "drum-pads" ? Drum : Music2 : Activity;
            const typeLabel = t(group
              ? beforeKey === key ? "tree.groupBefore" : "tree.groupProcessed"
              : layer.player.type === "instrument" ? "score.title"
              : layer.player.type === "sample" ? "editor.sample"
              : layer.player.type === "impact" ? "impact.timelineType"
              : (isWaterScene(layer.player.type) || isFoleyScene(layer.player.type) || layer.player.type === "rodSwing")
                ? `content.${layer.player.type}` : "editor.synth");
            const movingIds = chosen ? ids : [layer.id];
            const tail = result?.tails?.[key] ?? 0;
            const editDuration = Math.max(parent.duration, duration - offset);
            const percent = (time: number) => Math.max(0, Math.min(100, time / duration * 100)) + "%";
            const phraseLane = showPhrases && layer.player.type === "instrument" && voices?.length
              ? renderPhraseLane?.({
                  layer, address, parent, offset, audible, duration, cue, bpm: musicTempo, snap, chosen,
                  viewport: navigation.viewport,
                  onSelect: event => onSelect(address, event),
                  onOpenNotes: beat => onOpenNotes(address, beat),
                })
              : null;
            return (
              <div
                key={key}
                className={`layer-row tree-row ${chosen ? "selected" : ""} ${layer.muted ? "muted" : ""} ${reorder.hover?.key === key ? `node-drop-${reorder.hover.mode}` : ""} ${reorder.active?.keys.includes(key) ? "node-dragging" : ""}`}
                data-node-address={key}
                data-node-group={group ? "true" : "false"}
                data-group-window={audible ? true : undefined}
                aria-description={audible ? t("player.groupWindow") : undefined}
                style={{
                  "--track-hue": hue,
                  "--group-window-start": audible && percent(audible.start),
                  "--group-window-end": audible && percent(audible.end),
                } as CSSProperties}
                role="treeitem"
                aria-level={address.path.length - viewPath.length + 1}
                aria-selected={chosen}
                aria-expanded={group ? !closed.has(key) && !needsSourceTimeline(layer) : undefined}
              >
                <div className="tree-frozen-identity">
                <div
                  className="tree-identity"
                  style={{
                    paddingLeft: Math.min(48, (address.path.length - viewPath.length) * 12),
                  }}
                >
                  <button
                    className="node-drag-handle"
                    aria-label={t("tree.drag", layer.name)}
                    title={t("tree.dragHint")}
                    onPointerDown={(e) =>
                      reorder.begin(
                        e,
                        address,
                        chosen ? ids : [layer.id],
                        layer.name,
                      )
                    }
                    onPointerMove={reorder.move}
                    onPointerUp={reorder.end}
                    onPointerCancel={reorder.cancel}
                    onLostPointerCapture={reorder.cancel}
                    onKeyDown={(e) => {
                      if (
                        e.altKey &&
                        ["ArrowUp", "ArrowDown"].includes(e.key)
                      ) {
                        e.preventDefault();
                        e.stopPropagation();
                        const index = parent.inputs.indexOf(layer);
                        if (
                          (e.key === "ArrowUp" && index > 0) ||
                          (e.key === "ArrowDown" &&
                            index < parent.inputs.length - 1)
                        )
                          onMove(
                            address.path,
                            [layer.id],
                            address.path,
                            parent.inputs[
                              index + (e.key === "ArrowUp" ? -1 : 2)
                            ]?.id,
                          );
                      }
                    }}
                  >
                    <GripVertical size={14} />
                  </button>
                  {group && (
                    <button
                      className="icon-button"
                      disabled={needsSourceTimeline(layer)}
                      title={needsSourceTimeline(layer) ? t("player.editGroup") : undefined}
                      aria-label={t(
                        closed.has(key) || needsSourceTimeline(layer) ? "tree.expand" : "tree.collapse",
                        layer.name,
                      )}
                      onClick={() =>
                        setClosed((prev) => {
                          const next = new Set(prev);
                          next.has(key) ? next.delete(key) : next.add(key);
                          return next;
                        })
                      }
                    >
                      {closed.has(key) || needsSourceTimeline(layer) ? (
                        <ChevronRight size={13} />
                      ) : (
                        <ChevronDown size={13} />
                      )}
                    </button>
                  )}
                  <button
                    className="tree-node-name"
                    onClick={(e) => onSelect(address, e)}
                    title={`${layer.name} · ${typeLabel}`}
                    aria-label={layer.name}
                    aria-description={typeLabel}
                  >
                    <TrackIcon size={14} aria-hidden="true" />
                    <strong>{trackHeight === "compact" ? trackTitle(layer, parent.inputs) : layer.name}</strong>
                    {trackHeight !== "detailed" && voices?.length === 1 && voices[0].name !== layer.name && (
                      <small className="track-voice" title={voices[0].name}>{voices[0].name}</small>
                    )}
                    {(trackHeight === "detailed" || group) && <small>{typeLabel}</small>}
                  </button>
                  {layer.locked && (
                    <span className="track-lock-indicator" role="img" aria-label={t("editor.locked")} title={t("editor.locked")}>
                      <Lock size={12} aria-hidden="true" />
                    </span>
                  )}
                  {layer.player.type === "instrument" && (
                    <button
                      className="tree-note-toggle"
                      aria-expanded={key === expandedTrack}
                      aria-label={mode && scoreLabels
                        ? performanceEditorText(mode, key === expandedTrack ? scoreLabels.collapse : scoreLabels.open) + " · " + layer.name
                        : t(key === expandedTrack ? "grid.collapseTrack" : "grid.openTrack", layer.name)}
                      onClick={() => key === expandedTrack ? onCollapseNotes() : onOpenNotes(address)}
                    >
                      {mode && scoreLabels ? performanceEditorText(mode, scoreLabels.button) : t("roll.notes")}
                    </button>
                  )}
                  {group && <div className="track-quick-actions track-group-add">
                    {renderAdd([...address.path, layer.id], layer.name)}
                  </div>}
                </div>
                <div className="track-quick-actions">
                <button
                  className={`icon-button track-preview ${playing === `node-${key}` ? "is-playing" : ""}`}
                  aria-label={t("tree.preview", layer.name)}
                  title={t("tree.previewHelp")}
                  onClick={() => onPreview(address)}
                >
                  {playing === `node-${key}` ? (
                    <Square size={13} />
                  ) : (
                    <Play size={13} />
                  )}
                </button>
                <button type="button" className={layer.muted ? "toggle on" : "toggle"}
                  aria-pressed={layer.muted} aria-label={`${t("editor.muted")} ${layer.name}`}
                  onClick={() => onPatch(address, { muted: !layer.muted })}>
                  {t("editor.muted")}
                </button>
                <button type="button" className={layer.solo ? "toggle on" : "toggle"}
                  aria-pressed={layer.solo} aria-label={`${t("editor.solo")} ${layer.name}`}
                  onClick={() => onPatch(address, { solo: !layer.solo })}>
                  {t("editor.solo")}
                </button>
                <TrackGain parent={parent} layer={layer} onChange={patch => onPatch(address, patch)} />
                <DropdownMenu>
                  <DropdownMenuTrigger className="icon-button" aria-label={t("tree.moreActions", layer.name)}
                    title={t("tree.moreActions", layer.name)}>
                    <Ellipsis size={15} aria-hidden="true" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuCheckboxItem checked={layer.locked} onCheckedChange={locked => onPatch(address, { locked })}>
                      {t("editor.lock")}
                    </DropdownMenuCheckboxItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" title={t("tree.deleteNodeHelp")}
                      aria-label={t("tree.deleteNode", layer.name)} onClick={() => onDeleteNode(address)}>
                      <Trash2 size={14} /> {t("action.delete")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                </div>
                </div>
                {layer.player.type === "instrument" && !voices?.length
                  ? <button className="empty-note-voice" onClick={() => onChooseNoteVoice(address)}>{t("add.chooseVoice")}</button>
                  : phraseLane != null ? (
                    <div className="layer-lane instrument-lane phrase-lane" onClick={event => {
                      if (event.target !== event.currentTarget) return;
                      if (event.ctrlKey || event.metaKey || event.shiftKey) onSelect(address, event);
                      else onClearSelection();
                    }}>
                      {phraseLane}
                      <div className="layer-playhead" aria-hidden="true"
                        style={{ left: `clamp(0px, ${percent(cue)}, calc(100% - 1px))` }} />
                    </div>
                  ) : <TimelineClip
                  layer={layer}
                  offset={offset}
                  editDuration={editDuration}
                  projectDuration={duration}
                  snapBpm={snap ? musicTempo : undefined}
                  position={cue}
                  data={result?.processedLayers?.[key] ?? result?.inputs[key]}
                  tail={tail}
                  sampleRate={result?.sampleRate}
                  tailData={result?.processedLayers?.[key]}
                  moveOnly={false}
                  onSelect={(event) => onSelect(address, event)}
                  onClearSelection={onClearSelection}
                  onBegin={onBegin}
                  onOpenNotes={layer.player.score ? beat => onOpenNotes(address, beat) : undefined}
                  disabledParameters={(parent.controls ?? []).flatMap((c) =>
                    c.mappings
                      .filter((m) => m.layerId === layer.id)
                      .map((m) => m.parameter),
                  )}
                  snapTargets={
                    snap
                      ? [
                          cue,
                          0,
                          ...(!viewPath.length ? root.videoReference?.markers.map((m) => m.time) ?? [] :
                            []),
                          ...rows
                            .filter(r => {
                              const branchId = r.address.path[address.path.length] ?? r.layer.id;
                              return !address.path.every((part, i) => r.address.path[i] === part) || !movingIds.includes(branchId);
                            })
                            .flatMap((r) => [r.offset + r.layer.start, r.offset + r.layer.start + r.layer.duration]
                              .filter(edge => !r.audible || (edge >= r.audible.start && edge <= r.audible.end))),
                        ]
                      : []
                  }
                  displayLayer={placement && { ...placement, start: placement.start + offset }}
                  onPreview={(next) =>
                    setDraft(
                      next
                        ? {
                            path: address.path,
                            inputs: boundedSelection(
                              parent.inputs,
                              movingIds,
                              layer,
                              { ...next, start: next.start - offset },
                              editDuration,
                            ),
                          }
                        : null,
                    )
                  }
                  onCommit={(next) => {
                    setDraft(null);
                    onTiming(address, {
                      ...next,
                      ...(next.start === undefined
                        ? {}
                        : { start: next.start - offset }),
                    }, editDuration);
                  }}
                />}
                {key === expandedTrack && layer.player.score && renderNotes({
                  viewport:navigation.viewport, offset, duration, cue, bpm: musicTempo, onGuide:setGuideTime,
                  zoomForNotes: secondsPerBeat => {
                    const viewport = navigation.viewport.current;
                    const ruler = viewport?.querySelector<HTMLElement>(".layer-time-ruler");
                    if (zoom !== 1 || !viewport || !ruler || !ruler.clientWidth) return false;
                    // At overview scale short notes can be only a few pixels wide. Keep every track on the same scale.
                    const desiredWidth = duration / secondsPerBeat * 40;
                    if (desiredWidth <= ruler.clientWidth) return false;
                    const factor = 1 + (desiredWidth - ruler.clientWidth) / viewport.clientWidth;
                    automaticZoom.current = Math.min(factor, Math.max(8, Math.ceil(duration / 2)));
                    onZoom(automaticZoom.current);
                    return true;
                  },
                  snapOnset:(time,tolerance)=>snap ? nearestTrackOnset(rows.filter(r=>r.layer!==layer),time,tolerance,duration) : undefined,
                  placement,
                })}
              </div>
            );
          })}
          {!rows.length && (emptyState || <p className="empty-state">{t("editor.empty")}</p>)}
          {expandedTrack && guideTime !== null && <div className="tree-row note-guide-row" aria-hidden="true">
            <div className="note-guide-lane"><i style={{left:guideTime/duration*100+"%"}} /></div>
          </div>}
        </div>
      </div>
    </div>
  );
}
