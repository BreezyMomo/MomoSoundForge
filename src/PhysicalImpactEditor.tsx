import { Button, WorkbenchNumberInput, WorkbenchSlider } from "@momo/workbench/react";
import { Play } from "lucide-react";
import { t } from "./i18n";
import { InspectorSection } from "./InspectorSection";
import {
  impactContactMs, impactMaterials, impactMountings, impactParameterLimits, impactStrikers,
  setImpactMaterial, setImpactPreset, setImpactStriker, type ImpactParameters,
} from "./impactPhysical";
import "./physical-impact-editor.css";

type ImpactNumber = keyof typeof impactParameterLimits;

function Choice<T extends string>({field, value, choices, onChange}: {
  field: string; value: T; choices: readonly T[]; onChange: (choice: T) => void;
}) {
  const label = t("impact." + field);
  return <label className="text-field">
    <span>{label}</span>
    <select aria-label={label} value={value} onChange={e => {
      const selected = choices.find(choice => choice === e.currentTarget.value);
      if (selected !== undefined) onChange(selected);
    }}>
      {choices.map(choice => <option key={choice} value={choice}>{t(`impact.${field}.${choice}`)}</option>)}
    </select>
  </label>;
}

function NumericField({field, parameters, step, unit, scale = 1, onChange}: {
  field: ImpactNumber; parameters: ImpactParameters; step: number; unit: string; scale?: number;
  onChange: (key: ImpactNumber, value: number) => void;
}) {
  const [min, max] = impactParameterLimits[field];
  const directional = parameters.material === "wood" && (field === "youngGPa" || field === "poisson");
  const label = t("impact." + field + (directional ? ".wood" : ""));
  return <label className="impact-number">
    <span>{label} <small>{unit}</small></span>
    <WorkbenchNumberInput label={label} min={min * scale} max={max * scale} step={step}
      value={Number((parameters[field] * scale).toFixed(4))} onValueCommit={v => onChange(field, v / scale)} />
  </label>;
}

export function PhysicalImpactEditor({parameters, onChange, onAudition, inLibrary = false}: {
  parameters: ImpactParameters; onChange: (next: ImpactParameters, field: string) => void;
  onAudition?: () => void;
  inLibrary?: boolean;
}) {
  const p = parameters;
  const update = <K extends keyof ImpactParameters>(field: K, value: ImpactParameters[K]) => {
    if (p[field] !== value) onChange({...p, [field]: value}, field);
  };
  const numberField = (field: ImpactNumber, step: number, unit: string, scale = 1) =>
    <NumericField field={field} parameters={p} step={step} unit={unit} scale={scale} onChange={update} />;
  const [minForce, maxForce] = impactParameterLimits.force;
  const sectionId = (id: string) => inLibrary ? `library:${id}` : id;
  const main = <>
      <div className="impact-presets" role="group" aria-label={t("impact.preset")}>
        <span>{t("impact.preset")}</span>
        {(["plate", "wall"] as const).map(preset => <Button key={preset} size="sm" variant="outline"
          onClick={() => onChange(setImpactPreset(p, preset), "preset")}>{t("impact.preset." + preset)}</Button>)}
      </div>
      <div className="impact-field-grid">
        <Choice field="material" value={p.material} choices={impactMaterials}
          onChange={id => onChange(setImpactMaterial(p, id), "material")} />
        <Choice field="striker" value={p.striker} choices={impactStrikers}
          onChange={id => onChange(setImpactStriker(p, id), "striker")} />
        <Choice field="mounting" value={p.mounting} choices={impactMountings}
          onChange={id => update("mounting", id)} />
        {numberField("thicknessMm", 0.1, "mm")}
      </div>
      <div className="impact-strength">
        <div><span>{t("impact.force")}</span><output>{Number(p.force.toFixed(2))} ×</output></div>
        <WorkbenchSlider label={t("impact.force")} min={minForce} max={maxForce} step={0.05}
          value={p.force} onValueChange={value => update("force", value)} />
      </div>
      {onAudition && <Button className="impact-audition" size="sm" variant="outline"
        onClick={onAudition}><Play size={14} aria-hidden="true" />{t("impact.audition")}</Button>}
  </>;
  return <>
    {inLibrary ? <div className="inspector-section-body">{main}</div>
      : <InspectorSection id="source:impact" title={t("inspector.source.impact")} scope={t("inspector.contentScope")}>{main}</InspectorSection>}
    <InspectorSection id={sectionId("impact-geometry")} title={t("impact.geometry")} defaultOpen={false}>
      <div className="impact-field-grid">
        {numberField("lengthMm", 1, "mm")}
        {numberField("widthMm", 1, "mm")}
      </div>
      <div className="impact-position">
        <p className="field-help">{t("impact.hitPadHelp")}</p>
        <div className="impact-position-pad" aria-hidden="true" onPointerDown={e => {
          if (e.button !== 0 || !e.isPrimary) return;
          const frame = e.currentTarget.getBoundingClientRect();
          const position = (offset: number, span: number, field: "hitX" | "hitY") => {
            const [min, max] = impactParameterLimits[field];
            return Math.min(max, Math.max(min, Math.round(100 * offset / span) / 100));
          };
          onChange({...p, hitX: position(e.clientX - frame.left, frame.width, "hitX"),
            hitY: position(e.clientY - frame.top, frame.height, "hitY")}, "position");
        }}>
          <i style={{left: `${p.hitX * 100}%`, top: `${p.hitY * 100}%`}} />
        </div>
      </div>
      <div className="impact-field-grid">
        {numberField("hitX", 1, "%", 100)}
        {numberField("hitY", 1, "%", 100)}
      </div>
    </InspectorSection>
    <InspectorSection id={sectionId("impact-contact")} title={t("impact.contact")} defaultOpen={false}>
      <Choice field="contactMode" value={p.contactMode} choices={["auto", "fixed"] as const}
        onChange={mode => update("contactMode", mode)} />
      {p.contactMode === "auto" ? <>
        <p className="field-help">{t("impact.estimatedContact", impactContactMs(p).toFixed(3))}</p>
        <div className="impact-field-grid">
          {numberField("headMassG", 0.5, "g")}
          {numberField("tipRadiusMm", 0.5, "mm")}
          {numberField("headStiffnessScale", 0.05, "×")}
        </div>
      </> : numberField("contactMs", 0.01, "ms")}
      <div className="impact-field-grid">
        {numberField("damping", 0.05, "×")}
        {numberField("room", 1, "%", 100)}
      </div>
    </InspectorSection>
    <InspectorSection id={sectionId("impact-material-properties")} title={t("impact.materialProperties")} defaultOpen={false}>
      <div className="impact-field-grid">
        {numberField("youngGPa", 0.001, "GPa")}
        {numberField("density", 1, "kg/m³")}
        {numberField("poisson", 0.001, "")}
      </div>
    </InspectorSection>
  </>;
}
