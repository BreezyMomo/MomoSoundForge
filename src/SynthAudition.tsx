import { availableVersionName } from "./folderLibrary";
import { useMemo, useState } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
} from "@momo/workbench/react";
import { SynthParameterSlider } from "./SynthParameterSlider";
import { t } from "./i18n";
import type { SoundResource } from "./soundResources";
import { applyTrial, libraryTrials, trialParameters, type TrialValues } from "./libraryAudition";

export function SynthAudition({
  resource,
  trialKey,
  onPreview,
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
  onPreview: (values:TrialValues) => void;
  onExport: (values:TrialValues) => Promise<void>;
  onClose: () => void;
  onUse: (resource: SoundResource) => void;
  onSaveVersion: (resource: SoundResource, name: string) => Promise<string>;
  canUse: boolean;
  busy: boolean;
  versionNames: string[];
}) {
  const parameters = useMemo(() => trialParameters(resource), [resource]);
  const [values, setValues] = useState<TrialValues>(() => libraryTrials.get(trialKey) ?? {});
  function change(next:TrialValues) {
    if (Object.keys(next).length) libraryTrials.set(trialKey,next);
    else libraryTrials.delete(trialKey);
    setValues(next);
  }
  function adjusted(variable:string, value:number, initial:number) {
    const next = {...values, [variable]:value};
    if (value === initial) delete next[variable];
    return next;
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
      const savedName = await onSaveVersion(applyTrial(resource,values), name.trim());
      setSaved(savedName);
      setNaming(false);
    } catch (e) { setError(t(e instanceof Error && e.message.startsWith("resources.") ? e.message : "resources.versionStorage")); }
    finally { setSaving(false); }
  }
  const [exporting,setExporting] = useState(false);
  async function exportWav() {
    setExporting(true); setError("");
    try { await onExport(values); }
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
        {parameters.map((p) => (
          <SynthParameterSlider key={p.variable} parameter={p} editNumber={p.bind==="duration"} value={values[p.variable] ?? p.default}
            onChange={v => change(adjusted(p.variable,v,p.default))}
            onCommit={v => onPreview(adjusted(p.variable,v,p.default))}/>
        ))}
        <div className="button-group">
          <Button variant="outline" onClick={() => onPreview(values)}>
            {t("resources.listen")}
          </Button>
          <Button disabled={exporting||busy} onClick={()=>void exportWav()}>{t("export.downloadFormat","WAV")}</Button>
          <Button variant="outline" disabled={!canUse||busy} onClick={() => onUse(applyTrial(resource,values))}>
            {t("resources.use")}
          </Button>
          {resource.kind==="synth" && !naming && <Button variant="outline" onClick={beginNaming}>{t("resources.saveVersion")}</Button>}
          {Object.keys(values).length>0 && <Button variant="ghost" onClick={()=>{change({});onPreview({});}}>{t("pro.resetControl")}</Button>}
        </div>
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
