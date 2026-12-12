import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  FieldGroup,
  Field,
  FieldLabel,
  WorkbenchChoice,
  Input,
  Checkbox,
} from "@momo/workbench/react";
import { AudioLines, Check, FileArchive, Play, Repeat2, Square } from "lucide-react";
import { Range } from "./Inspector";
import { t } from "./i18n";
import type { Project } from "./model";
import { barCount, projectTempo } from "./projectTempo";
import { Waveform } from "./Waveform";
import {
  EXPORT_FORMATS,
  loopDurationSeconds,
  type ExportSettings,
  type ExportFormat,
  type ExportResult,
} from "./exportAudio";
import { exportFilename, exportPairFilename } from "./exportPair";
import "./rangeControls.css";

export function ExportDialog({
  open,
  encodingStatus,
  project,
  settings,
  onSettings,
  onPreview,
  previewing,
  onExport,
  onExportPair,
  onExportPack,
  variationCount,
  busy,
  output,
  preparing,
  preparationError,
  onClose,
}: {
  open: boolean;
  encodingStatus: string;
  project: Project;
  settings: ExportSettings;
  onSettings: (settings: ExportSettings) => void;
  onPreview: () => void;
  previewing: boolean;
  onExport: () => void;
  onExportPair: () => void;
  onExportPack: () => void;
  variationCount: number;
  busy: boolean;
  output: ExportResult | null;
  preparing: boolean;
  preparationError: string;
  onClose: () => void;
}) {
  const region = project.loopRegion;
  const tempo = projectTempo(project);
  const loopOnly = settings.loopOnly && !!region;
  const filename = exportFilename(project, settings);
  const pairHint = region && t("range.pairHint",
    exportFilename(project, { ...settings, loopOnly: false }),
    exportFilename(project, { ...settings, loopOnly: true }));
  const unavailable = busy || preparing || !!preparationError || !output;
  const rangeLabel = (seconds: number) => {
    const time = t("range.seconds", Number(seconds.toFixed(3)));
    return tempo ? time + " · " + t("music.bars", barCount(seconds, tempo)) : time;
  };
  const loopSeconds = region && loopDurationSeconds(region);
  const outputSeconds = output && !preparing && !preparationError
    ? output.left.length / output.sampleRate : undefined;
  const silent = !!output && !preparing && !preparationError && output.peak === 0;
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <DialogContent
        className="sound-export-dialog wb:max-h-[calc(100dvh-2rem)] wb:overflow-y-auto"
        finalFocus={() =>
          document.querySelector<HTMLButtonElement>(".export-button")
        }
      >
        <DialogHeader>
          <DialogTitle>{t("pro.export")}</DialogTitle>
          <DialogDescription>
            {project.name}
            {!region && " · " + t("editor.durationSummary", Number(project.duration.toFixed(3)))}
          </DialogDescription>
        </DialogHeader>
        {region && loopSeconds !== undefined && (
          <div className="export-range">
            <div className="export-range-options" role="group" aria-label={t("range.export")}>
              <Button id="export-full" variant={!loopOnly ? "secondary" : "outline"}
                aria-pressed={!loopOnly} disabled={busy}
                onClick={() => loopOnly && onSettings({ ...settings, loopOnly: false })}>
                <AudioLines aria-hidden="true" />
                <span>
                  <strong>{t("range.full")}</strong>
                  <span>{rangeLabel(project.duration)}</span>
                </span>
                {!loopOnly && <Check className="export-range-check" aria-hidden="true" />}
              </Button>
              <Button id="export-loopOnly" variant={loopOnly ? "secondary" : "outline"}
                aria-pressed={loopOnly} disabled={busy}
                onClick={() => !loopOnly && onSettings({ ...settings, loopOnly: true })}>
                <Repeat2 aria-hidden="true" />
                <span>
                  <strong>{t("range.loop")}</strong>
                  <span>{rangeLabel(loopSeconds)}</span>
                </span>
                {loopOnly && <Check className="export-range-check" aria-hidden="true" />}
              </Button>
            </div>
            {region.crossfade > 0 && <p className="wb:text-muted-foreground">
              {t("range.overlap", Number((region.end - region.start).toFixed(3)),
                Number(region.crossfade.toFixed(3)), Number(loopSeconds.toFixed(3)))}
            </p>}
          </div>
        )}
        {preparing && <p className="export-range-pending" role="status">{t("export.preparing")}</p>}
        {preparationError && <p role="alert">{t(preparationError)}</p>}
        {output && outputSeconds !== undefined && (
          <section className="export-preview" aria-label={t("export.result")}>
            <div role="status">
              <strong>{t("export.duration", outputSeconds.toFixed(3))}</strong>
              {tempo && <span> · {t("music.bars", barCount(outputSeconds, tempo))}</span>}
            </div>
            <Waveform
              data={output.left}
              right={output.right}
              label={t("export.result")}
            />
            {output.exportInfo && output.exportInfo.silenceSeconds > 0 && (
              <p className="wb:text-muted-foreground">
                {t(
                  "export.durationParts",
                  output.exportInfo.audioSeconds.toFixed(3),
                  output.exportInfo.silenceSeconds.toFixed(3),
                )}
              </p>
            )}
            {output.tailLimited && <p>{t("tree.tailLimited")}</p>}
          </section>
        )}
        <fieldset disabled={busy} className="export-fields">
          <FieldGroup className="sound-export-grid">
            <Field>
              <FieldLabel>{t("export.format")}</FieldLabel>
              <WorkbenchChoice
                label={t("export.format")}
                value={settings.format}
                disabled={busy}
                items={EXPORT_FORMATS.map((format) => ({
                  value: format,
                  label: t("export.format." + format),
                }))}
                onValueChange={(format) =>
                  onSettings({ ...settings, format: format as ExportFormat })
                }
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="export-prefix">{t(region ? "range.prefix" : "pro.prefix")}</FieldLabel>
              <Input
                id="export-prefix"
                placeholder={project.name}
                value={settings.prefix}
                maxLength={80}
                disabled={busy}
                onChange={(event) =>
                  onSettings({ ...settings, prefix: event.target.value })
                }
              />
            </Field>
            <Field>
              <FieldLabel>{t("pro.sampleRate")}</FieldLabel>
              <WorkbenchChoice
                label={t("pro.sampleRate")}
                value={String(settings.sampleRate)}
                disabled={busy}
                items={[22050, 44100, 48000].map((rate) => ({
                  value: String(rate),
                  label: rate + " Hz",
                }))}
                onValueChange={(rate) =>
                  onSettings({ ...settings, sampleRate: Number(rate) })
                }
              />
            </Field>
            <Field>
              <FieldLabel>{t("pro.channels")}</FieldLabel>
              <WorkbenchChoice
                label={t("pro.channels")}
                value={settings.mono ? "mono" : "stereo"}
                disabled={busy}
                items={["stereo", "mono"].map((value) => ({
                  value,
                  label: t("pro." + value),
                }))}
                onValueChange={(value) =>
                  onSettings({ ...settings, mono: value === "mono" })
                }
              />
            </Field>
            <Range
              label={t("pro.tail")}
              value={settings.tail}
              min={0}
              max={2}
              step={0.01}
              unit="s"
              disabled={busy || loopOnly}
              onChange={(tail) => onSettings({ ...settings, tail })}
            />
          </FieldGroup>
          <FieldGroup className="sound-option-fields">
            {(
              ["preserveTail", "trimSilence", "normalize"] as const
            ).map((key) => (
              <Field key={key} orientation="horizontal" className="wb:w-auto">
                <Checkbox
                  id={"export-" + key}
                  checked={settings[key] && (!loopOnly || key === "normalize")}
                  disabled={busy || (loopOnly && key !== "normalize")}
                  onCheckedChange={(checked) =>
                    onSettings({ ...settings, [key]: checked })
                  }
                />
                <FieldLabel htmlFor={"export-" + key}>
                  {t("pro." + key)}
                </FieldLabel>
              </Field>
            ))}
          </FieldGroup>
          {settings.normalize && (
            <Range
              label={t("pro.targetRms")}
              value={settings.targetRms}
              min={-36}
              max={-6}
              step={0.1}
              unit="dBFS"
              disabled={busy}
              onChange={(targetRms) => onSettings({ ...settings, targetRms })}
            />
          )}
        </fieldset>
        <p className="wb:text-muted-foreground">
          {t("export.hint." + settings.format)}
        </p>
        <details className="export-range-help wb:text-muted-foreground">
          <summary>{t("range.exportDetails")}</summary>
          <p>{t(loopOnly ? "export.loopRangeHint" : "export.rangeHint")}</p>
          {pairHint && <p>{pairHint}</p>}
          <p>{t("pro.exportHelp")}</p>
        </details>
        {encodingStatus && <p role="status">{t(encodingStatus)}</p>}
        {silent && <p id="export-silent-notice" role="status" className="export-silent-notice">
          {t("export.silentNotice")}
        </p>}
        <div className="export-filenames">
          <span id="export-filename">{t("range.file")} <bdi>{filename}</bdi></span>
          {region && <span id="export-pair-filename" title={pairHint}>
            ZIP <bdi>{exportPairFilename(project, settings)}</bdi>
          </span>}
        </div>
        <div className="wb:flex wb:flex-wrap wb:gap-2">
          <Button
            variant={previewing ? "secondary" : "outline"}
            aria-pressed={previewing}
            disabled={!previewing && unavailable}
            onClick={onPreview}
          >
            {previewing ? <Square aria-hidden="true" /> : <Play aria-hidden="true" />}
            {t(previewing ? "range.stopPreview" : loopOnly ? "range.previewLoop" : "range.previewOutput")}
          </Button>
          <Button
            disabled={unavailable}
            aria-describedby={silent ? "export-filename export-silent-notice" : "export-filename"}
            onClick={onExport}
          >
            {t(silent ? "export.downloadSilent" : "export.downloadFormat", settings.format.toUpperCase())}
          </Button>
          {region && <Button id="export-pair" variant="outline" disabled={unavailable}
            title={pairHint}
            aria-describedby={silent ? "export-pair-filename export-silent-notice" : "export-pair-filename"}
            onClick={onExportPair}>
            <FileArchive aria-hidden="true" />
            {t("range.exportPair")}
          </Button>}
          <Button
            variant="outline"
            disabled={
              busy || preparing || !!preparationError || !variationCount
            }
            onClick={onExportPack}
          >
            {t("export.pack", variationCount)}
          </Button>
        </div>
        {output && outputSeconds !== undefined && (
          <p className="wb:text-muted-foreground">
            {t(
              "pro.outputInfo",
              (output.left.length / output.sampleRate).toFixed(3),
              (20 * Math.log10(output.peak || 1e-9)).toFixed(1),
              (20 * Math.log10(output.rms || 1e-9)).toFixed(1),
            )}
            {!silent && output.rms < 0.001 && " · " + t("pro.silentWarning")}
            {output.gainReduction < 0.999 && " · " + t("pro.limitWarning")}
            {output.sourcePeak > 1 && " · " + t("pro.clipWarning")}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
