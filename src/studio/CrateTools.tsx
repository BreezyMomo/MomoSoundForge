import { useId, useMemo, useState } from "react";
import { Button, WorkbenchSlider } from "@momo/workbench/react";
import { ChevronDown, ChevronRight, Package, Play, Shuffle } from "lucide-react";
import { t } from "../i18n";
import type { Project } from "../model";
import {
  crateProject,
  defaultCrate,
  partIds,
  readCrate,
  updateCrateProject,
  type Crate,
} from "./crate";
import "./crateTools.css";

/** Assign display names once, so subsequent language changes keep the original track labels. */
export function createCrateTemplate(name = t("studio.crate")) {
  const project = crateProject(defaultCrate, name);
  partIds.forEach((part, i) => { project.inputs[i].name = t("studio." + part); });
  return project;
}

type Props = {
  project: Project;
  onChange: (project: Project) => void;
  onAudition?: (project: Project) => void;
  onMore: () => void;
};

export default function CrateTools({ project, onChange, onAudition, onMore }: Props) {
  const recipe = useMemo(() => readCrate(project), [project]);
  const id = useId();
  const [open, setOpen] = useState(true);
  const [drag, setDrag] = useState<{ project: Project; value: number }>();
  if (!recipe) return null;

  const force = drag?.project === project ? drag.value : recipe.force;
  const adjust = (patch: Partial<Pick<Crate, "force" | "ground" | "filled">>) => {
    const next = updateCrateProject(project, { ...recipe, ...patch });
    if (next !== project) onChange(next);
  };
  const option = (key: string, selected: boolean, choose: () => void) => (
    <Button key={key} size="sm" variant={selected ? "secondary" : "ghost"}
      aria-pressed={selected} onClick={choose}>
      {t("studio." + key)}
    </Button>
  );
  return (
    <section className="crate-tools" aria-label={t("crateTools.title")}>
      <div className="crate-tools-heading">
        <Button size="sm" variant="ghost" aria-expanded={open} aria-controls={id}
          onClick={() => setOpen(!open)}>
          {open ? <ChevronDown aria-hidden="true"/> : <ChevronRight aria-hidden="true"/>}
          <Package aria-hidden="true"/>{t("crateTools.title")}
        </Button>
        {!open && <small>
          {recipe.force}% · {t("studio." + recipe.ground)} · {t(recipe.filled ? "studio.filled" : "studio.unfilled")}
        </small>}
        <div className="crate-tools-actions">
          <Button size="sm" variant="outline" disabled={!onAudition} onClick={() => onAudition?.(project)}>
            <Play aria-hidden="true"/>{t("studio.listen")}
          </Button>
          <Button size="sm" variant="outline" onClick={onMore}>
            <Shuffle aria-hidden="true"/>{t("crateTools.variants")}
          </Button>
        </div>
      </div>
      <div className="crate-tools-fields" id={id} hidden={!open}>
        <div className="crate-tools-strength">
          <div>{t("studio.force")}<output>{force}%</output></div>
          <div>
            <span>{t("studio.light")}</span>
            <WorkbenchSlider label={t("studio.force")} min={0} max={100} step={1} value={force}
              onValueChange={value => setDrag({ project, value })}
              onValueCommit={value => {
                setDrag(undefined);
                if ((!drag || drag.project === project) && value !== recipe.force) adjust({ force: value });
              }}/>
            <span>{t("studio.heavy")}</span>
          </div>
        </div>
        <div>
          {t("studio.ground")}
          <div role="group" aria-label={t("studio.ground")}>
            {(["wood", "stone", "earth"] as const).map(ground =>
              option(ground, recipe.ground === ground, () => adjust({ ground })),
            )}
          </div>
        </div>
        <div>
          {t("studio.inside")}
          <div role="group" aria-label={t("studio.inside")}>
            {option("unfilled", !recipe.filled, () => adjust({ filled: false }))}
            {option("filled", recipe.filled, () => adjust({ filled: true }))}
          </div>
        </div>
      </div>
    </section>
  );
}
