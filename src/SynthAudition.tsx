import { availableVersionName } from "./folderLibrary";
import { useRef, useState } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
} from "@momo/workbench/react";
import { SynthParameterSlider } from "./SynthParameterSlider";
import { t } from "./i18n";
import type { Project } from "./model";
import { resourceProject, type SoundResource } from "./soundResources";
import { synthParameters, type SynthDefinition } from "./synthesizers";
import { withScDefaults } from "./supercollider/parameters";

export function SynthAudition({
  resource,
  onPreview,
  onClose,
  onSaveVersion,
  onUse,
  canUse,
  versionNames,
}: {
  resource: SoundResource;
  onPreview: (p: Project, key: string) => void;
  onClose: () => void;
  onUse: (resource: SoundResource) => void;
  onSaveVersion: (resource: SoundResource, name: string) => Promise<string>;
  canUse: boolean;
  versionNames: string[];
}) {
  const auditionNumber = useRef(0);
  const definition = resource.payload as SynthDefinition;
  const parameters = synthParameters(definition);
  const [values, setValues] = useState<Record<string, number>>(() =>
    Object.fromEntries(parameters.map((p) => [p.variable, p.default])),
  );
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
      const savedName = await onSaveVersion(tuned(values), name.trim());
      setSaved(savedName);
      setNaming(false);
    } catch (e) { setError(t(e instanceof Error && e.message.startsWith("resources.") ? e.message : "resources.versionStorage")); }
    finally { setSaving(false); }
  }
  function tuned(settings: Record<string, number>): SoundResource {
    const program = definition.scProgram;
    if (program?.voice !== "authored-v1") throw Error("definition.invalid");
    return {
      ...resource,
      payload: {
        ...definition,
        scProgram: {
          ...program,
          source: withScDefaults(program.source, settings),
        },
      },
    };
  }
  const preview = (settings: Record<string, number>) =>
    onPreview(
      resourceProject(tuned(settings)),
      "resource-preview-" + resource.id + "-" + ++auditionNumber.current,
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="resource-dialog">
        <DialogTitle>{resource.name}</DialogTitle>
        {parameters.map((p) => (
          <SynthParameterSlider key={p.variable} parameter={p} value={values[p.variable]}
            onChange={v => setValues(prev => ({...prev,[p.variable]:v}))}
            onCommit={v => preview({...values,[p.variable]:v})}/>
        ))}
        <div className="button-group">
          <Button variant="outline" onClick={() => preview(values)}>
            {t("resources.listen")}
          </Button>
          <Button disabled={!canUse} onClick={() => onUse(tuned(values))}>
            {t("resources.use")}
          </Button>
          {!naming && <Button variant="outline" onClick={beginNaming}>{t("resources.saveVersion")}</Button>}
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
