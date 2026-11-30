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
  onUse,
  canUse,
}: {
  resource: SoundResource;
  onPreview: (p: Project, key: string) => void;
  onClose: () => void;
  onUse: (resource: SoundResource) => void;
  canUse: boolean;
}) {
  const auditionNumber = useRef(0);
  const definition = resource.payload as SynthDefinition;
  const parameters = synthParameters(definition);
  const [values, setValues] = useState<Record<string, number>>(() =>
    Object.fromEntries(parameters.map((p) => [p.variable, p.default])),
  );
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
        </div>
      </DialogContent>
    </Dialog>
  );
}
