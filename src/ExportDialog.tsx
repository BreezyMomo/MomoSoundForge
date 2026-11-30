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
import { Range } from "./Inspector";
import { t } from "./i18n";
import type { Project } from "./model";
import { barCount, projectTempo } from "./projectTempo";
import { Waveform } from "./Waveform";
import {
  EXPORT_FORMATS,
  type ExportSettings,
  type ExportFormat,
  type ExportResult,
} from "./exportAudio";

export function ExportDialog({
  open,
  encodingStatus,
  project,
  settings,
  onSettings,
  onPreview,
  onExport,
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
  onExport: () => void;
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
          <DialogDescription>{project.name}</DialogDescription>
        </DialogHeader>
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
              <FieldLabel htmlFor="export-prefix">{t("pro.prefix")}</FieldLabel>
              <Input
                id="export-prefix"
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
              ["preserveTail", "trimSilence", "normalize", "loopOnly"] as const
            ).map((key) => (
              <Field key={key} orientation="horizontal" className="wb:w-auto">
                <Checkbox
                  id={"export-" + key}
                  checked={
                    settings[key] &&
                    (key !== "loopOnly" || !!region) &&
                    (!(key === "trimSilence" || key === "preserveTail") ||
                      !loopOnly)
                  }
                  disabled={
                    busy ||
                    (key === "loopOnly" && !region) ||
                    (loopOnly &&
                      (key === "trimSilence" || key === "preserveTail"))
                  }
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
          {t(loopOnly ? "export.loopRangeHint" : "export.rangeHint")}
        </p>
        {preparing && <p role="status">{t("export.preparing")}</p>}
        {preparationError && <p role="alert">{t(preparationError)}</p>}
        {output && !preparing && (
          <section className="export-preview" aria-label={t("export.result")}>
            <strong>
              {t(
                "export.duration",
                (output.left.length / output.sampleRate).toFixed(3),
              )}
            </strong>
            {tempo && <span> · {t("music.bars", barCount(output.left.length / output.sampleRate, tempo))}</span>}
            <Waveform
              data={output.left}
              right={output.right}
              label={t("export.result")}
            />
            {output.exportInfo && (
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
        <p className="wb:text-muted-foreground">
          {t("export.hint." + settings.format)}
        </p>
        <p className="wb:text-muted-foreground">{t("pro.exportHelp")}</p>
        {encodingStatus && <p role="status">{t(encodingStatus)}</p>}
        {silent && <p id="export-silent-notice" role="status" className="export-silent-notice">
          {t("export.silentNotice")}
        </p>}
        <div className="wb:flex wb:flex-wrap wb:gap-2">
          <Button
            variant="outline"
            disabled={busy || preparing || !!preparationError || !output}
            onClick={onPreview}
          >
            {t("pro.previewExport")}
          </Button>
          <Button
            disabled={busy || preparing || !!preparationError || !output}
            aria-describedby={silent ? "export-silent-notice" : undefined}
            onClick={onExport}
          >
            {t(silent ? "export.downloadSilent" : "export.downloadFormat", settings.format.toUpperCase())}
          </Button>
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
        {output && (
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
