import { useEffect, useRef, useState } from "react";
import { Button, Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@momo/workbench/react";
import { AudioLines, ChevronDown, Repeat2, Play, Square, X, ScanLine } from "lucide-react";
import type { Project } from "./model";
import { TimeInput } from "./Inspector";
import { ProjectTools } from "./ProjectTools";
import { t } from "./i18n";
import { loopDurationSeconds } from "./exportAudio";
import { barCount, projectTempo } from "./projectTempo";
import "./rangeControls.css";

export function WaveformTools({ project, cue, ready, busy, truncated, extendedDuration, tailLimited,
  renderError, tailOnly = false, barSnap = false, onChange, onLoop, onSeam, seamPlaying = false,
  loopOverview, onToggleOverview }: {
  loopOverview?: boolean; onToggleOverview?: () => void;
  project: Project; cue: number; ready: boolean; busy: boolean; truncated: boolean;
  extendedDuration: number; tailLimited: boolean; seamPlaying?: boolean;
  renderError?: string; tailOnly?: boolean; barSnap?: boolean;
  onChange: (project: Project) => void; onLoop: () => void; onSeam: () => void;
}) {
  const [open, setOpen] = useState<"duration" | "loop" | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(280);
  const measure = () => {
    if (host.current) setHeight(Math.max(48, Math.min(440, window.innerHeight - host.current.getBoundingClientRect().bottom - 16)));
  };
  const toggle = (target: "duration" | "loop", value: boolean) => { measure(); setOpen(value ? target : null); };
  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => { window.removeEventListener("resize", measure); window.removeEventListener("scroll", measure, true); };
  }, [open]);
  const region = project.loopRegion;
  const loopSeconds = region && loopDurationSeconds(region);
  const tempo = region && projectTempo(project);
  const bounds = region && t("pro.loopSummary", region.start.toFixed(3), region.end.toFixed(3));
  const missing = (extendedDuration - project.duration).toFixed(3);
  const close = <Button variant="ghost" size="icon" aria-label={t("action.close")} onClick={() => setOpen(null)}><X size={14} /></Button>;
  return <div className="waveform-tools" ref={host}>
    <Popover open={open === "duration"} onOpenChange={value => toggle("duration", value)}>
      <PopoverTrigger render={<Button variant="outline" size="sm" />}>
        {t("editor.durationSummary", Number(project.duration.toFixed(3)))}<ChevronDown size={12} />
      </PopoverTrigger>
      <PopoverContent align="start" side="bottom" className="waveform-tool-popover" style={{ maxHeight: height }}>
        <div className="waveform-tool-heading"><PopoverTitle>{t("editor.duration")}</PopoverTitle>{close}</div>
        <label className="range-field"><span>{t("editor.duration")} · s</span>
          <TimeInput label={t("editor.duration")} value={project.duration} min={0.1}
            onChange={duration => onChange({ ...project, duration })} />
        </label>
        <Button variant="outline" disabled={!ready || busy}
          onClick={() => onChange({ ...project, duration: extendedDuration })}>
          {t("editor.extendToContent")}
        </Button>
        <Button variant="outline" disabled={cue < 0.1} title={cue < 0.1 ? t("editor.cueTooEarly") : undefined}
          onClick={() => onChange({ ...project, duration: Math.max(0.1, Math.round(cue * 1000) / 1000) })}>
          {t("editor.durationToCue", cue.toFixed(3))}
        </Button>
        {cue < 0.1 && <p className="field-help">{t("editor.cueTooEarly")}</p>}
        <p className="field-help" role="status">{!ready ? t(renderError || "tree.waveUpdating") : truncated
          ? t(tailOnly ? "range.tailWarning" : "range.clipWarning", project.duration.toFixed(3), missing)
          : t("editor.rangeComplete")}</p>
        <p className="field-help">{t("editor.extendHelp")}{tailLimited && ` ${t("tree.tailLimited")}`}</p>
      </PopoverContent>
    </Popover>
    <Popover open={open === "loop"} onOpenChange={value => toggle("loop", value)}>
      <PopoverTrigger render={<Button variant="outline" size="sm" title={bounds} />}>
        {loopSeconds !== undefined ? <>
          <Repeat2 size={14} aria-hidden="true" />
          {t("range.cycle", Number(loopSeconds.toFixed(3)))}
          {tempo && <span className="waveform-loop-bars"> · {t("music.bars", barCount(loopSeconds, tempo))}</span>}
        </> : t("pro.loopWhole")}
        <ChevronDown size={12} />
      </PopoverTrigger>
      <PopoverContent align="start" side="bottom" className="waveform-tool-popover" style={{ maxHeight: height }}>
        <div className="waveform-tool-heading"><PopoverTitle>{bounds ?? t("pro.loopRange")}</PopoverTitle>{close}</div>
        <ProjectTools project={project} cue={cue} onChange={onChange} onLoop={onLoop} onSeam={onSeam} busy={busy} barSnap={barSnap} />
      </PopoverContent>
    </Popover>
    {region && <Button variant={seamPlaying ? "secondary" : "outline"} size="sm"
      disabled={busy || !ready} aria-pressed={seamPlaying}
      title={t("range.seamHint")} onClick={onSeam}>
      {seamPlaying ? <Square size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
      {t(seamPlaying ? "range.stopSeam" : "range.previewSeam")}
    </Button>}
    {ready && truncated && <span className="range-truncation" role="status">
      {t(tailOnly ? "range.tailOutside" : "range.clipOutside", missing)}
    </span>}
    {onToggleOverview && <Button size="sm" variant={loopOverview ? "secondary" : "outline"}
      className="mix-view-toggle" title={t(loopOverview ? "track.masterViewHelp" : "track.loopViewHelp")}
      onClick={onToggleOverview}>
      {loopOverview ? <AudioLines size={14} /> : <ScanLine size={14} />}
      {t(loopOverview ? "track.master" : "track.loopView")}
    </Button>}
  </div>;
}
