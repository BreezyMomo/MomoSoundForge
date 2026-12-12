import { availableVersionName } from "./folderLibrary";
import { useEffect, useMemo, useState } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
} from "@momo/workbench/react";
import { Play, Square } from "lucide-react";
import { SynthParameterSlider } from "./SynthParameterSlider";
import { formatSynthValue, type SynthParameter } from "./synthesizers";
import { t } from "./i18n";
import { resourceProject, type SoundResource } from "./soundResources";
import { audioResult, contentRange } from "./exportAudio";
import type { RecordingDefinition } from "./recordingDefinition";
import { sampleFrames } from "./sampleReference";
import { applyLibraryTrial, libraryTrials, nativeEffectContext, nativeEffectSettings, trialParameters, type LibraryTrial } from "./libraryAudition";
import { withLayerValue, type LayerField, type LayerValue, type Player, type Project, type RenderResult } from "./model";
import { PhysicalImpactEditor } from "./PhysicalImpactEditor";
import { RodSwingControls, WaterAndFoleyControls } from "./NativeEffectControls";
import { AutoAuditionToggle } from "./AutoAuditionToggle";
import { setAutoAuditionPreference, useAutoAuditionPreference } from "./autoAuditionPreference";
import { useParameterAudition } from "./useParameterAudition";
import "./synthAudition.css";

const maxEffectSeconds = 3;
type ComparisonTarget = "original" | "adjusted" | "burst";

/** Check the authored duration before requesting any audio. Never decode a recording just to show the button. */
export function canBurstPreview(resource: SoundResource) {
  if (resource.kind === "instrument") return false;
  if (resource.kind === "recording") {
    const d = resource.payload as RecordingDefinition;
    return !d.loop && sampleFrames(d.asset) / d.asset.sampleRate / 2 ** (d.tuneCents / 1200) <= maxEffectSeconds;
  }
  if (resource.kind === "sound" && (resource.payload as Project).duration > maxEffectSeconds) return false;
  const project = resourceProject(resource, true);
  const musical = (p: Project): boolean => !!p.loopRegion || p.inputs.some(
    item => item.loop || !!item.player.score || (!!item.player.mix && musical(item.player.mix)),
  );
  return !musical(project) && project.duration <= maxEffectSeconds && contentRange(project, {}).tailEnd <= maxEffectSeconds;
}

/** Stack three one-shots on the sample grid. Never change the cached render used for export. */
export function burstPreview(audio: RenderResult): RenderResult {
  const { sampleRate, left, right } = audio;
  if (left.length > maxEffectSeconds * sampleRate + 1) return audio;
  const step = Math.round(sampleRate * 0.2);
  const mix = (input: Float32Array) => {
    const output = new Float32Array(input.length + 2 * step);
    for (let i = 0; i < input.length; i++) {
      output[i] += input[i];
      output[i + step] += input[i];
      output[i + 2 * step] += input[i];
    }
    return output;
  };
  const l = mix(left), r = mix(right);
  let peak = 0;
  for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
  const gain = peak > 0.98 ? 0.98 / peak : 1;
  if (gain < 1) for (let i = 0; i < l.length; i++) {
    l[i] *= gain;
    r[i] *= gain;
  }
  return { ...audioResult(l, r, sampleRate), gainReduction: gain, sourcePeak: peak };
}

/** Pending renders share the playback ID, so a second click stops a slow preview too. */
export function trialPlayback(previewId: string | null, trial?: LibraryTrial) {
  const match = previewId?.match(/^resource-preview-trial-(auto-)?(original|adjusted|burst)-\d+$/);
  const active = match?.[2];
  return {
    auto: !!match?.[1], active,
    action(target: ComparisonTarget) {
      if (target === active) return { type: "stop" } as const;
      if (target === "adjusted" && !trial) return { type: "disabled" } as const;
      return { type: "play", trial: target === "original" ? undefined : trial } as const;
    },
  };
}

export function trialChanges(trial: LibraryTrial | undefined, parameters: SynthParameter[], original?: Player): string[] {
  if (!trial) return [];
  if (trial.kind === "parameters") return parameters.flatMap(p => {
    const value = trial.values[p.variable];
    if (value === undefined || value === p.default) return [];
    return [`${p.name || p.variable} ${formatSynthValue(p, p.default)} → ${formatSynthValue(p, value)}`];
  });
  if (!original) return [];
  const { impact, foley, water, rodSwing } = trial.settings;
  const before = original.impact ?? original.foley ?? original.water ?? original.rodSwing;
  const after: Record<string, string | number> | undefined = impact ?? foley ?? water ?? rodSwing;
  if (!before || !after) return [];
  const labels: Record<string, string> = {
    overhangMm: "foley.overhang", deflectionMm: "foley.deflection", speed: "foley.speed", pressure: "foley.pressure",
    radiusMm: "water.radius", density: "water.density",
    diameterMm: "pro.param.rodSwing.diameterMm", speedMps: "pro.param.rodSwing.speedMps",
  };
  return Object.entries(before).flatMap(([key, initial]) => {
    const value = after[key];
    if (value === initial || value === undefined) return [];
    const label = impact ? "impact." + key : labels[key];
    if (!label) return [];
    const display = (v: string | number) => {
      if (typeof v === "string") return t(label + "." + v);
      if (["hitX", "hitY", "room"].includes(key)) return Number((v * 100).toFixed(4)) + "%";
      return Number(v.toFixed(4));
    };
    return [`${t(label)} ${display(initial)} → ${display(value)}`];
  });
}

export function SynthAudition({
  resource,
  trialKey,
  onPreview,
  onPreparePreview,
  onStopPreview,
  previewId,
  onExport,
  onClose,
  onSaveVersion,
  onUse,
  canUse,
  busy,
  versionNames,
}: {
  resource: SoundResource;
  trialKey: string;
  onPreview: (trial: LibraryTrial | undefined, signal?: AbortSignal, burst?: boolean) => void;
  onPreparePreview: () => void;
  onStopPreview: () => void;
  previewId: string | null;
  onExport: (trial: LibraryTrial | undefined) => Promise<void>;
  onClose: () => void;
  onUse: (resource: SoundResource) => void;
  onSaveVersion: (resource: SoundResource, name: string) => Promise<string>;
  canUse: boolean;
  busy: boolean;
  versionNames: string[];
}) {
  const native = useMemo(() => nativeEffectContext(resource), [resource]);
  const parameters = useMemo(() => native ? [] : trialParameters(resource), [native, resource]);
  const [trial, setTrial] = useState(() => libraryTrials.get(trialKey));
  const autoAudition = useAutoAuditionPreference();
  const { queue: queueAudition, cancel: cancelAudition } = useParameterAudition();
  const { auto: autoPreviewActive, active, action } = trialPlayback(previewId, trial);
  useEffect(() => {
    if (autoAudition) return;
    cancelAudition();
    if (autoPreviewActive) onStopPreview();
  }, [autoAudition, autoPreviewActive, cancelAudition, onStopPreview]);
  const adjustedResource = useMemo(() => applyLibraryTrial(resource, trial), [resource, trial]);
  const canBurst = useMemo(() => canBurstPreview(adjustedResource), [adjustedResource]);
  const layer = trial && native ? nativeEffectContext(adjustedResource)?.layer : native?.layer;
  const values = trial?.kind === "parameters" ? trial.values : {};
  const changes = trialChanges(trial, parameters, native?.layer.player);
  function change(next: LibraryTrial | undefined) {
    if (JSON.stringify(libraryTrials.get(trialKey)) === JSON.stringify(next)) return;
    if (active === "adjusted" || active === "burst") onStopPreview();
    if (next) libraryTrials.set(trialKey,next);
    else libraryTrials.delete(trialKey);
    setTrial(next);
    if (autoAudition) {
      onPreparePreview();
      queueAudition(signal => onPreview(next, signal));
    }
  }
  function previewButton(target: ComparisonTarget) {
    const next = action(target);
    const stop = next.type === "stop";
    const label = target === "burst"
      ? t(stop ? "resources.stopBurst" : "resources.playBurst")
      : target === "original"
      ? t(stop ? "resources.stopOriginal" : "resources.playOriginal")
      : t(stop ? "resources.stopAdjusted" : "resources.playAdjusted");
    return <Button variant={stop ? "secondary" : "outline"} size="sm"
      title={target === "burst" ? t("resources.burstHint") : undefined}
      aria-pressed={stop} disabled={next.type === "disabled" || (busy && !stop)}
      onClick={() => {
        cancelAudition();
        if (stop) onStopPreview();
        else if (next.type === "play") onPreview(next.trial, undefined, target === "burst");
      }}>
      {stop ? <Square size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
      {label}
    </Button>;
  }
  function adjusted(variable:string, value:number, initial:number) {
    const next = {...values, [variable]:value};
    if (value === initial) delete next[variable];
    return Object.keys(next).length ? { kind: "parameters" as const, values: next } : undefined;
  }
  function changeNative(key: LayerField, value: LayerValue) {
    if (!native || !layer) return;
    const settings = nativeEffectSettings(withLayerValue(layer, key, value).player);
    change(JSON.stringify(settings) === JSON.stringify(nativeEffectSettings(native.layer.player)) ? undefined : { kind: "native", settings });
  }
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  function beginNaming() {
    const base = t("resources.versionDefault", resource.name).slice(0,116);
    setName(availableVersionName(base,[...versionNames,saved]));
    setNaming(true);
    setSaved("");
    setError("");
  }
  const suggestedName = naming ? availableVersionName(name,versionNames) : "";
  async function saveVersion() {
    if (saving || !name.trim()) return;
    setSaving(true);
    setError("");
    try {
      const savedName = await onSaveVersion(adjustedResource, name.trim());
      setSaved(savedName);
      setNaming(false);
    } catch (e) { setError(t(e instanceof Error && e.message.startsWith("resources.") ? e.message : "resources.versionStorage")); }
    finally { setSaving(false); }
  }
  const [exporting,setExporting] = useState(false);
  async function exportWav() {
    setExporting(true); setError("");
    try { await onExport(trial); }
    catch (e) { setError(t(e instanceof Error && e.message.startsWith("error.") ? e.message : "error.render")); }
    finally { setExporting(false); }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="resource-dialog library-tuning">
        <DialogTitle>{resource.name}</DialogTitle>
        <div className="trial-compare" role="group" aria-label={t("resources.compare")}>
          <div className="button-group">
            {previewButton("original")}
            {previewButton("adjusted")}
            {canBurst && previewButton("burst")}
            <AutoAuditionToggle enabled={autoAudition} onChange={setAutoAuditionPreference} />
          </div>
          <div className="trial-change-row">
            <div className="trial-changes" role="status">
              {changes.length
                ? <><strong>{t("resources.trialAdjusted")}</strong> · {changes.join(" · ")}</>
                : t("resources.compareHint")}
            </div>
            <Button variant="ghost" size="sm" disabled={!trial} onClick={() => change(undefined)}>
              {t("pro.resetControl")}
            </Button>
          </div>
        </div>
        {layer && (layer.player.impact
          ? <PhysicalImpactEditor inLibrary parameters={layer.player.impact} onChange={impact => changeNative("impact", impact)} />
          : layer.player.rodSwing
            ? <RodSwingControls layer={layer} onChange={changeNative} />
            : <WaterAndFoleyControls layer={layer} onChange={changeNative} />)}
        {parameters.map((p) => (
          <SynthParameterSlider key={p.variable} parameter={p} editNumber={p.bind==="duration"} value={values[p.variable] ?? p.default}
            onChange={v => change(adjusted(p.variable,v,p.default))}/>
        ))}
        <div className="button-group">
          <Button disabled={exporting||busy} onClick={()=>void exportWav()}>{t("export.downloadFormat","WAV")}</Button>
          <Button variant="outline" disabled={!canUse||busy} onClick={() => { cancelAudition(); onUse(adjustedResource); }}>
            {t("resources.use")}
          </Button>
          {resource.kind==="synth" && !naming && <Button variant="outline" onClick={beginNaming}>{t("resources.saveVersion")}</Button>}
        </div>
        {(trial || canBurst) && <p className="field-help trial-use-hint">
          {trial && t("resources.compareUseHint")}
          {canBurst && " " + t("resources.burstHint")}
        </p>}
        {naming && <form className="version-save" onSubmit={e => {e.preventDefault(); void saveVersion();}}>
          <label className="resource-field">{t("resources.versionName")}
            <input autoFocus maxLength={120} value={name} disabled={saving} onChange={e=>setName(e.target.value)}/>
          </label>
          <Button type="submit" disabled={saving||!name.trim()}>{t("resources.saveVersion")}</Button>
          <Button type="button" variant="ghost" disabled={saving} onClick={()=>{setNaming(false);setError("");}}>{t("resources.cancel")}</Button>
        </form>}
        {naming && suggestedName !== name.trim() && <p role="status">{t("resources.duplicateVersion",suggestedName)}</p>}
        {saved && <p role="status">{t("resources.versionSaved",saved)}</p>}
        {error && <p role="alert">{error}</p>}
      </DialogContent>
    </Dialog>
  );
}
