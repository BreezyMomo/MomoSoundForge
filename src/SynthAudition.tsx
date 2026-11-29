import { useState } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  Slider,
} from "@momo/workbench/react";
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
      resource.id + "-" + Object.values(settings).join("-"),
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
          <div className="effect-control" key={p.variable}>
            <div>
              <strong>{p.name || p.variable}</strong>
              <output>{Number(values[p.variable].toFixed(3))}</output>
            </div>
            <Slider
              aria-label={p.name || p.variable}
              min={p.min}
              max={p.max}
              step={p.step}
              value={[values[p.variable]]}
              onValueChange={(v) =>
                setValues((prev) => ({
                  ...prev,
                  [p.variable]: Array.isArray(v) ? v[0] : v,
                }))
              }
              onValueCommitted={(v) =>
                preview({
                  ...values,
                  [p.variable]: Array.isArray(v) ? v[0] : v,
                })
              }
            />
          </div>
        ))}
        <div className="button-group">
          <Button variant="outline" onClick={() => preview(values)}>
            {t("resources.listen")}
          </Button>
          <Button disabled={!canUse} onClick={() => onUse(tuned(values))}>
            {t("sfx.insert")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
