import { useState, type ReactNode } from "react";
import { Button, Popover, PopoverContent, PopoverTitle, PopoverTrigger, WorkbenchChoice } from "@momo/workbench/react";
import { Hand, Minus, Plus, ChevronDown, RotateCcw, Trash2, X, Copy, CircleHelp, Scan } from "lucide-react";
import { Range } from "./Inspector";
import { t } from "./i18n";
import type { TrackHeight } from "./trackLayout";

export type TimelineTools = {
  handMode: boolean;
  onHandMode: (value: boolean) => void;
  onZoomView: (value: number) => void;
  groups: { path: string[]; name: string }[];
};

export function LayerToolbar({ handMode, onHandMode, groups, path, ids,
  canResetCrop, onResetCrop, snap, onSnap, zoom, onZoom, duration, trackHeight, onTrackHeight, arrangementTools,
  canDuplicate, onDuplicate, onDelete, canGroup, onGroup, onMove, children, waveformHelp, tailLimited }: TimelineTools & {
  path: string[]; ids: string[];
  trackHeight: TrackHeight; onTrackHeight: (value: TrackHeight) => void;
  arrangementTools?: ReactNode;
  canResetCrop: boolean; onResetCrop: () => void;
  snap: boolean; onSnap: (value: boolean) => void; zoom: number; onZoom: (value: number) => void; duration: number;
  canDuplicate: boolean; onDuplicate: () => void; canGroup: boolean; onGroup: () => void;
  onDelete: () => void;
  onMove: (target: string[]) => void; children: ReactNode; waveformHelp: string; tailLimited: boolean;
}) {
  const [open, setOpen] = useState<"selection" | "view" | "help" | null>(null);
  const [destination, setDestination] = useState("[]");
  // A group cannot be moved into itself or one of its descendants.
  const targets = groups.filter(group => !ids.some(id => [...path, id].every((part, i) => group.path[i] === part)));
  const target = targets.some(group => JSON.stringify(group.path) === destination) ? destination : "[]";
  const close = () => setOpen(null);
  const compact = !!arrangementTools;
  const popover = (kind: "selection" | "view" | "help", label: string, player: ReactNode) => (
    <Popover open={open === kind} onOpenChange={value => setOpen(value ? kind : null)}>
      <PopoverTrigger aria-label={label} title={label} render={<Button variant="outline" size={compact ? kind === "help" ? "icon-sm" : "sm" : "default"} />}>
        {compact && kind === "help" ? <CircleHelp size={15}/> : <>{label}<ChevronDown size={12} /></>}
      </PopoverTrigger>
      <PopoverContent align="start" className="layer-tool-popover">
        <div className="layer-tool-heading"><PopoverTitle>{label}</PopoverTitle>
          <Button variant="ghost" size="icon-sm" aria-label={t("action.close")} onClick={close}><X size={14} /></Button>
        </div>
        {player}
      </PopoverContent>
    </Popover>
  );
  return <>
    <div className="layer-toolbar">
      <div className="timeline-navigation-tools" role="group" aria-label={t("timeline.navigation")}>
        <Button variant={handMode ? "secondary" : "outline"} size={compact ? "icon-sm" : "default"} aria-pressed={handMode} aria-label={t("timeline.hand")} title={t("timeline.navigationHelp")} onClick={() => onHandMode(!handMode)}><Hand size={14} />{!compact && t("timeline.hand")}</Button>
        <Button variant="outline" size="icon-sm" aria-label={t("timeline.zoomOut")} disabled={zoom <= 1} onClick={() => onZoom(zoom / 1.25)}><Minus size={14} /></Button>
        <span className="timeline-zoom-value">{zoom.toFixed(2)}×</span>
        <Button variant="outline" size="icon-sm" aria-label={t("timeline.zoomIn")} disabled={zoom >= Math.max(8, Math.ceil(duration / 2))} onClick={() => onZoom(zoom * 1.25)}><Plus size={14} /></Button>
        <Button variant="outline" size={compact ? "icon-sm" : "default"} aria-label={t("timeline.showAll")} title={t("timeline.showAll")} onClick={() => onZoom(1)}>
          {compact ? <Scan size={14}/> : t("timeline.showAll")}
        </Button>
      </div>
      <label className="layer-snap"><input type="checkbox" checked={snap} onChange={e => onSnap(e.target.checked)}
        aria-label={t("pro.snap")} />{t("tree.snapShort")}</label>
      <Button variant="outline" size={compact ? "icon-sm" : "default"} aria-label={t("pro.copySelection")} title={t("pro.copySelection")} disabled={!canDuplicate} onClick={onDuplicate}>
        {compact ? <Copy size={14}/> : t("pro.copySelection")}
      </Button>
      <Button variant="outline" size={compact ? "icon-sm" : "default"} disabled={!ids.length} onClick={onDelete} aria-label={t("tree.deleteSelection")} title={t("tree.deleteHelp")}>
        <Trash2 size={14} />{!compact && t("tree.deleteSelection")}
      </Button>
      {popover("selection", t("tree.selectionMenu", ids.length), <div className="layer-selection-settings">
        {canResetCrop && <Button variant="outline" onClick={() => { onResetCrop(); close(); }}><RotateCcw size={14} />{t("editor.resetCrop")}</Button>}
        <Button variant="outline" disabled={!canGroup} onClick={() => { onGroup(); close(); }}>{t("tree.groupSelected")}</Button>
        <div className="layer-move-settings">
          <WorkbenchChoice label={t("tree.destination")} value={target} onValueChange={setDestination}
            items={targets.map(group => ({ value: JSON.stringify(group.path), label: group.name }))} />
          <Button variant="outline" disabled={!ids.length || target === JSON.stringify(path)}
            onClick={() => { onMove(JSON.parse(target)); close(); }}>{t("tree.moveInto")}</Button>
        </div>
        <div className="layer-selection-actions">{children}</div>
      </div>)}
      {popover("view", t("tree.view"), <>
        <div className="track-density" role="group" aria-label={t("track.height")}>
          <span>{t("track.height")}</span>
          {(["compact", "normal", "detailed"] as const).map(size => (
            <Button key={size} size="sm" variant={trackHeight === size ? "secondary" : "outline"}
              aria-pressed={trackHeight === size} onClick={() => onTrackHeight(size)}>
              {t(`track.height.${size}`)}
            </Button>
          ))}
        </div>
        <Range label={t("pro.zoom")} value={zoom} min={1} max={Math.max(8, Math.ceil(duration / 2))} step={0.25} unit="×" onChange={onZoom} />
        <Button variant="outline" onClick={() => onZoom(1)}>{t("pro.fit")}</Button>
      </>)}
      {popover("help", t("tree.operationHelp"), <div className="layer-help-player">
        <p>{t("timeline.navigationHelp")}</p><p>{t("pro.selectHelp")}</p><p>{t("tree.deleteHelp")}</p><p>{t("editor.stretchHelp")}</p><p>{t("editor.cropHelp")}</p>
        <p>{t("tree.dragHelp")}</p><p>{t("roll.overviewHint")}</p><p>{waveformHelp}</p>
        <p>{t("tree.tailHelp")}{tailLimited && ` ${t("tree.tailLimited")}`}</p>
      </div>)}
      {arrangementTools && <div className="arrangement-add">{arrangementTools}</div>}
    </div>
  </>;
}
