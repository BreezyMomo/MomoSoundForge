import { availableVersionName } from "./folderLibrary";
import { useEffect, useMemo, useState } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
} from "@momo/workbench/react";
import { SynthParameterSlider } from "./SynthParameterSlider";
import { t } from "./i18n";
import type { SoundResource } from "./soundResources";
import { applyLibraryTrial, libraryTrials, nativeEffectContext, nativeEffectSettings, trialParameters, type LibraryTrial } from "./libraryAudition";
import { withLayerValue, type LayerField, type LayerValue } from "./model";
import { PhysicalImpactEditor } from "./PhysicalImpactEditor";
import { RodSwingControls, WaterAndFoleyControls } from "./NativeEffectControls";
import { AutoAuditionToggle } from "./AutoAuditionToggle";
import { setAutoAuditionPreference, useAutoAuditionPreference } from "./autoAuditionPreference";
import { useParameterAudition } from "./useParameterAudition";

export function SynthAudition({
  resource,
  trialKey,
  onPreview,
  onPreparePreview,
  onStopPreview,
  autoPreviewActive,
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
  onPreview: (trial: LibraryTrial | undefined, signal?: AbortSignal) => void;
  onPreparePreview: () => void;
  onStopPreview: () => void;
  autoPreviewActive: boolean;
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
  useEffect(() => {
    if (autoAudition) return;
    cancelAudition();
    if (autoPreviewActive) onStopPreview();
  }, [autoAudition, autoPreviewActive, cancelAudition, onStopPreview]);
  const adjustedResource = useMemo(() => applyLibraryTrial(resource, trial), [resource, trial]);
  const layer = trial && native ? nativeEffectContext(adjustedResource)?.layer : native?.layer;
  const values = trial?.kind === "parameters" ? trial.values : {};
  function change(next: LibraryTrial | undefined) {
    if (JSON.stringify(libraryTrials.get(trialKey)) === JSON.stringify(next)) return;
    if (next) libraryTrials.set(trialKey,next);
    else libraryTrials.delete(trialKey);
    setTrial(next);
    if (autoAudition) {
      onPreparePreview();
      queueAudition(signal => onPreview(next, signal));
    }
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
          <Button variant="outline" onClick={() => { cancelAudition(); onPreview(trial); }}>
            {t("resources.listen")}
          </Button>
          <Button disabled={exporting||busy} onClick={()=>void exportWav()}>{t("export.downloadFormat","WAV")}</Button>
          <Button variant="outline" disabled={!canUse||busy} onClick={() => onUse(adjustedResource)}>
            {t("resources.use")}
          </Button>
          {resource.kind==="synth" && !naming && <Button variant="outline" onClick={beginNaming}>{t("resources.saveVersion")}</Button>}
          {trial && <Button variant="ghost" onClick={() => change(undefined)}>{t("pro.resetControl")}</Button>}
        </div>
        <AutoAuditionToggle enabled={autoAudition} onChange={setAutoAuditionPreference} />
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
