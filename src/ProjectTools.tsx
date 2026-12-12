import { useState } from "react";
import { Range, TimeInput } from "./Inspector";
import { Button, Input } from "@momo/workbench/react";
import { loopDurationSeconds } from "./exportAudio";
import { barSeconds } from "./barSnap";
import { planLoopBars } from "./loopBars";
import { projectTempo } from "./projectTempo";
import { t } from "./i18n";
import type { Project } from "./model";
import type { LoopRegion } from "./advanced";

function LoopBarForm({ bpm, duration, region, onApply }: {
  bpm: number;
  duration: number;
  region?: LoopRegion;
  onApply: (region: LoopRegion) => void;
}) {
  const step = barSeconds(bpm);
  const [first, setFirst] = useState(String(Math.round((region?.start ?? 0) / step) + 1));
  const [count, setCount] = useState(String(Math.max(1, region
    ? Math.round(loopDurationSeconds(region) / step)
    : Math.floor((duration + 1e-9) / step))));
  const plan = planLoopBars(Number(first), Number(count), bpm, duration, region?.crossfade ?? 0);
  const same = region && plan.kind === "fit" &&
    Math.abs(plan.region.start - region.start) < 1e-9 && Math.abs(plan.region.end - region.end) < 1e-9;
  const seconds = (s: number) => Number(s.toFixed(3));
  return <form className="loop-bar-form" noValidate onSubmit={event => {
    event.preventDefault();
    if (plan.kind === "fit" && !same) onApply(plan.region);
  }}>
    <div className="pro-grid">
      <label>
        {t("range.firstBar")}
        <Input type="number" min={1} step={1} value={first} onChange={e => setFirst(e.currentTarget.value)} />
      </label>
      <label>
        {t("range.cycleBars")}
        <Input type="number" min={1} step={1} value={count} onChange={e => setCount(e.currentTarget.value)} />
      </label>
    </div>
    <div className="button-group">
      {[1, 2, 4, 8, 16].map(length =>
        <Button key={length} type="button" size="icon-sm" variant={Number(count) === length ? "secondary" : "outline"}
          aria-pressed={Number(count) === length} aria-label={t("music.bars", length)}
          onClick={() => setCount(String(length))}>{length}</Button>)}
      {plan.kind !== "reduceOverlap" && <Button type="submit" size="sm"
        disabled={plan.kind !== "fit" || !!same}>
        {t(same ? "range.barsApplied" : "range.applyBars")}
      </Button>}
    </div>
    {plan.kind === "invalid" && <p className="field-help" role="status">{t("range.positiveBars")}</p>}
    {plan.kind === "outside" && <p className="field-help" role="status">
      {t("range.notEnoughBars", plan.available)}
    </p>}
    {plan.kind === "reduceOverlap" && <>
      <p className="field-help" role="status">{t("range.overlapLimit", seconds(region?.crossfade ?? 0))}</p>
      <Button type="button" size="sm" onClick={() => onApply(plan.region)}>
        {plan.region.crossfade > 0
          ? t("range.applyShortOverlap", seconds(plan.region.crossfade))
          : t("range.applyWithoutOverlap")}
      </Button>
    </>}
  </form>;
}

export function ProjectTools({
  project,
  cue,
  onChange,
  onLoop,
  onSeam,
  busy,
  barSnap = false,
}: {
  project: Project;
  cue: number;
  onChange: (p: Project) => void;
  onLoop: () => void;
  onSeam: () => void;
  busy: boolean;
  barSnap?: boolean;
}) {
  const region = project.loopRegion;
  const bpm = projectTempo(project);
  const updateRegion = (
    start: number,
    end: number,
    crossfade = region?.crossfade ?? 0,
  ) =>
    onChange({
      ...project,
      loopRegion: {
        start,
        end,
        crossfade: Math.min(crossfade, (end - start) / 2),
      },
    });
  return (
      <div className={bpm ? "loop-settings loop-settings-music" : "loop-settings"}>
        <label>
          <input
            type="checkbox"
            checked={!!region}
            onChange={(e) =>
              onChange({
                ...project,
                loopRegion: e.target.checked
                  ? {
                      start: 0,
                      end: project.duration,
                      crossfade: Math.min(0.02, project.duration / 4),
                    }
                  : undefined,
              })
            }
          />
          {t("pro.enableLoop")}
        </label>
        {bpm && <LoopBarForm key={[bpm, project.duration, region?.start, region?.end, region?.crossfade].join("/")}
          bpm={bpm} duration={project.duration} region={region}
          onApply={loopRegion => onChange({ ...project, loopRegion })} />}
        {region && (
          <>
            <p className="field-help" role="status">
              {t(
                "range.overlap",
                Number((region.end - region.start).toFixed(3)),
                Number(region.crossfade.toFixed(3)),
                Number(loopDurationSeconds(region).toFixed(3)),
              )}
            </p>
            <div className="pro-grid">
              <label className="range-field"><span>{t("pro.loopStart")} · s</span><TimeInput
                label={t("pro.loopStart")}
                value={region.start}
                min={0}
                max={region.end - 0.01}
                onChange={(v) => updateRegion(v, region.end)}
              /></label>
              <label className="range-field"><span>{t("pro.loopEnd")} · s</span><TimeInput
                label={t("pro.loopEnd")}
                value={region.end}
                min={region.start + 0.01}
                max={project.duration}
                onChange={(v) => updateRegion(region.start, v)}
              /></label>
            </div>
            <div className="button-group">
              <Button variant="outline" size="sm"
                disabled={cue >= region.end - 0.01}
                onClick={() => updateRegion(cue, region.end)}
              >
                {t("pro.cueStart")}
              </Button>
              <Button variant="outline" size="sm"
                disabled={cue <= region.start + 0.01}
                onClick={() => updateRegion(region.start, cue)}
              >
                {t("pro.cueEnd")}
              </Button>
            </div>
            <p className="field-help">{t(bpm && barSnap ? "range.snapHint" : "pro.dragLoopHelp")}</p>
            <Range label={t("pro.crossfade")} value={region.crossfade} min={0}
              max={(region.end - region.start) / 2} step={0.001} unit="s"
              onChange={v => updateRegion(region.start, region.end, v)} />
            <div className="button-group">
              <Button variant="outline" size="sm" disabled={busy} onClick={onLoop}>
                {t("pro.previewLoop")}
              </Button>
              <Button variant="outline" size="sm" disabled={busy} onClick={onSeam}>
                {t("pro.previewSeam")}
              </Button>
            </div>
          </>
        )}
      </div>
  );
}
