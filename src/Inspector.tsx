import { hasReadOverflow, playerDuration } from "./playerPlayback";
import { SynthParameterSlider } from "./SynthParameterSlider";
import { Range } from "./Range";
export { Range } from "./Range";
import { synthParameters } from "./synthesizers";
import { parameterLabel } from "./ScParameterEditor";
import { compileAuthoredSynth } from "./supercollider/authoredSynth";
import {
  layerValue,
  withLayerValue,
  type LayerField,
  type LayerValue,
} from "./model";
import {
  Button, Popover, PopoverTrigger, PopoverContent, PopoverTitle,
  WorkbenchNumberInput,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@momo/workbench/react";
import type { ReactNode, Ref } from "react";
import { useEffect, useRef, useState } from "react";
import { Activity, ChevronDown, Copy, Trash2, SlidersHorizontal, Ellipsis, Play, X } from "lucide-react";
import type { PlayerInput, Project } from "./model";
import { t } from "./i18n";
import { AutomationEditor } from "./AuthoringTools";
import { gainCurvePeak, gainScaleLimit, scaleGainCurve } from "./automationGain";
import {
  PARAMS,
  boundControl,
  resolveControls,
  type Parameter,
  type Automation,
  type AutomationKey,
} from "./advanced";
import { InspectorSection, useInspectorTab, type InspectorTab } from "./InspectorSection";
import { PhysicalImpactEditor } from "./PhysicalImpactEditor";
import { defaultImpactParameters } from "./impactPhysical";
import { isWaterScene } from "./waterParameters";
import { isFoleyScene } from "./foleyParameters";
import { rodSwingParameterKey } from "./rodSwing";
import { rodSwingControls, WaterAndFoleyControls } from "./NativeEffectControls";
import "./inspector.css";

function peakPercent(automation: Automation) {
  const percent = gainCurvePeak(automation) * 100;
  return percent > 0 && percent < 0.1 ? "<0.1" : Number(percent.toFixed(1));
}

/** A relative edit starts at 100% each time. Outside the popover show the
 * stored maximum so the readout remains meaningful after undo and reload. */
export function GainCurveControl({ name, automation, compact = false, onChange }: {
  name: string;
  automation: Automation;
  compact?: boolean;
  onChange: (next: Automation) => void;
}) {
  const [open, setOpen] = useState(false);
  const [percent, setPercent] = useState(100);
  const peak = peakPercent(automation);
  const label = t("track.curveTrigger", name, peak);
  const limit = gainScaleLimit(automation);
  const next = scaleGainCurve(automation, percent);
  // Discard a pending relative edit if its source was replaced or undone.
  useEffect(() => setOpen(false), [automation]);
  return <Popover open={open} onOpenChange={value => {
    if (value) setPercent(100);
    setOpen(value);
  }}>
    <PopoverTrigger className={`gain-curve-trigger ${compact ? "is-compact" : ""}`}
      title={label} aria-label={label} aria-description={t("pro.curveControlled")}>
      <Activity size={13} aria-hidden="true" />
      <span>{t(compact ? "track.curve" : "track.curveGain")}</span>
      <strong>{peak}%</strong>
      <ChevronDown size={12} aria-hidden="true" />
    </PopoverTrigger>
    <PopoverContent align="start" className="layer-tool-popover gain-curve-popover">
      <div className="layer-tool-heading">
        <PopoverTitle>{t("track.curveTitle", name)}</PopoverTitle>
        <Button variant="ghost" size="icon-sm" aria-label={t("action.close")} onClick={() => setOpen(false)}><X size={14} /></Button>
      </div>
      {peak === 0 ? <p className="field-help">{t("track.curveSilent")}</p> : <>
        <Range label={t("track.curveRelative")} value={percent} min={1} max={limit} step={0.1}
          unit="%" onChange={setPercent} />
        <div className="gain-curve-presets">
          {([90, 100, 110] as const).map(value =>
            <Button key={value} size="sm" variant={percent === value ? "secondary" : "outline"}
              aria-pressed={percent === value} disabled={value > limit} onClick={() => setPercent(value)}>
              {t(value === 90 ? "track.curveLower" : value === 110 ? "track.curveHigher" : "track.curveOriginal")}
            </Button>)}
        </div>
        <div className="gain-curve-summary">
          <strong>{t("track.curveBeforeAfter", peak, peakPercent(next))}</strong>
          <p className="field-help">{t("track.curveExplanation", PARAMS.gain[1] * 100)}</p>
        </div>
        <div className="gain-curve-actions">
          <Button variant="outline" size="sm" onClick={() => setOpen(false)}>{t("action.cancel")}</Button>
          <Button size="sm" disabled={next === automation} onClick={() => {
            setOpen(false);
            onChange(next);
          }}>{t("action.apply")}</Button>
        </div>
      </>}
    </PopoverContent>
  </Popover>;
}

export function CommitText({
  value,
  onCommit,
  label,
  className = "",
  inputRef,
}: {
  value: string;
  onCommit: (v: string) => void;
  label: string;
  className?: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const [draft, setDraft] = useState(value),
    cancel = useRef(false);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      ref={inputRef}
      className={className}
      aria-label={label}
      title={value}
      value={draft}
      maxLength={120}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const next = cancel.current ? value : draft.trim() || value;
        cancel.current = false;
        setDraft(next);
        if (next !== value) onCommit(next);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          cancel.current = true;
          e.currentTarget.blur();
        }
      }}
    />
  );
}
export function TimeInput({
  label,
  value,
  min = 0,
  max,
  onChange,
  disabled = false,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  return (
    <WorkbenchNumberInput
      label={label}
      value={Number(value.toFixed(3))}
      min={min}
      max={max}
      step={0.001}
      disabled={disabled}
      onValueCommit={onChange}
    />
  );
}
export function Inspector({
  layer, project, scopeLabel = project.name, onChange, onDuplicate, onDelete, onEnter, onExpose,
  postProcessing, sourceEditor, onReplaceContent, onFitRange, definitionControl, onAuditionLayer,
}: {
  postProcessing?: ReactNode;
  sourceEditor?: ReactNode;
  definitionControl?: ReactNode;
  onReplaceContent?: () => void;
  onFitRange?: () => void;
  onAuditionLayer?: () => void;
  layer?: PlayerInput;
  project: Project;
  scopeLabel?: string;
  onChange: (key: LayerField, value: LayerValue, controlKey?: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onEnter: () => void;
  onExpose: (key: Parameter) => void;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const voice = layer?.player.synth?.scProgram?.voice;
  const focusSound = voice === "authored-v1" || layer?.player.type === "impact" || layer?.player.type === "rodSwing" ||
    isWaterScene(layer?.player.type) || isFoleyScene(layer?.player.type);
  const [tab, setTab] = useInspectorTab(focusSound ? layer?.id : undefined);
  if (!layer) return (
    <div className="empty-state"><SlidersHorizontal size={26} /><p>{t("prop.empty")}</p></div>
  );
  const effective = resolveControls(project).inputs.find(l => l.id === layer.id) ?? layer;
  const type = layer.player.type;
  const sc = layer.player.synth?.scProgram;
  const authored = sc?.voice==="authored-v1" ? sc : undefined;
  const sourceKind = type === "synth" ? `synth:${layer.player.synth?.algorithm ?? "oscillator-v1"}` : type;
  const range = (key: LayerField, label: string, min: number, max: number, step: number, unit = "") => {
    const driver = boundControl(project, layer.id, key);
    const curve = layer.automation?.[key as AutomationKey]?.length;
    if (key === "gain" && !driver && layer.automation?.gain?.length)
      return <GainCurveControl key={layer.id} name={layer.name} automation={layer.automation}
        onChange={next => onChange("automation", next, "track-gain")} />;
    return (
      <div key={key} className="exposable-field">
        <Range label={t(label)} value={layerValue(effective, key) as number} exactValue={!!rodSwingParameterKey(key)}
          min={min} max={max} step={step} unit={unit}
          unbounded={key === "start" || key === "duration" || key === "sourceEnd"}
          disabled={!!driver || !!curve} onChange={v => onChange(key, v)} />
        {driver ? <small>{t("pro.controlled", driver.name)}</small>
          : curve ? <small>{t("pro.curveControlled")}</small>
          : key in PARAMS ? <button className="expose-button" title={t("pro.exposeHint")}
            onClick={() => onExpose(key as Parameter)}>{t("pro.expose")}</button> : null}
      </div>
    );
  };
  const sample = type === "sample" ? project.assets[layer.player.assetId!] : undefined;
  return (
    <div className="inspector-content sound-properties">
      <Tabs value={tab} onValueChange={value => setTab(value as InspectorTab)} className="inspector-tabs">
      <div className="inspector-heading">
      <header className="inspector-context">
        <div className="inspector-title">
          <div className="inspector-identity">
            <span className="eyebrow">{t(`inspector.source.${type}`)}</span>
            <CommitText className="inspector-name" label={t("prop.name")} value={layer.name}
              onCommit={v => onChange("name", v)} />
          </div>
          <div className="button-group">
            <Popover open={moreOpen} onOpenChange={setMoreOpen}>
              <PopoverTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t("inspector.moreActions")} title={t("inspector.moreActions")} />}><Ellipsis size={15} /></PopoverTrigger>
              <PopoverContent align="end" className="layer-tool-popover">
                <div className="layer-tool-heading"><PopoverTitle>{t("inspector.moreActions")}</PopoverTitle><Button variant="ghost" size="icon-sm" aria-label={t("action.close")} onClick={() => setMoreOpen(false)}><X size={14} /></Button></div>
                <Button variant="outline" disabled={!onReplaceContent} onClick={() => { setMoreOpen(false); onReplaceContent?.(); }}>{t("inspector.replaceLayer")}</Button>
              </PopoverContent>
            </Popover>
            <button className="icon-button" title={t("action.duplicate")} aria-label={t("action.duplicate")}
              disabled={project.inputs.length >= 16} onClick={onDuplicate}><Copy size={15} /></button>
            <button className="icon-button" title={t("action.delete")} aria-label={t("action.delete")}
              onClick={onDelete}><Trash2 size={15} /></button>
          </div>
        </div>
        <p className="inspector-path" title={scopeLabel}>{t("inspector.scope", scopeLabel)}</p>
      </header>
        <TabsList variant="line" aria-label={t("inspector.tabs")} className="inspector-tab-list">
          {(["sound", "playback", "mix", "automation"] as const).map(value => (
            <TabsTrigger key={value} value={value}>{t(`inspector.tab.${value}`)}</TabsTrigger>
          ))}
        </TabsList>
      </div>
        <TabsContent value="sound" keepMounted className="inspector-tab-content">
          <p className="inspector-tab-hint">{t("inspector.soundHint")}</p>
          {type === "impact" ? <PhysicalImpactEditor parameters={layer.player.impact ?? defaultImpactParameters()}
            onChange={(next, field) => onChange("impact", next, field)} onAudition={onAuditionLayer} />
            : <InspectorSection key={`source:${sourceKind}`} id={`source:${sourceKind}`}
            title={t(`inspector.source.${type}`)} scope={t("inspector.contentScope")}>
            {definitionControl}
            {(isWaterScene(type) || isFoleyScene(type)) && <>
              <WaterAndFoleyControls layer={layer} onChange={onChange} />
              <Button size="sm" variant="outline" disabled={!onAuditionLayer} onClick={onAuditionLayer}>
                <Play size={14} aria-hidden="true" />{t(isWaterScene(type) ? "water.audition" : "foley.audition")}
              </Button>
            </>}
            {type === "rodSwing" && <>
              {rodSwingControls.map(([key, label, min, max, step, unit]) => range(key, label, min, max, step, unit))}
              <Button size="sm" variant="outline" disabled={!onAuditionLayer} onClick={onAuditionLayer}>
                <Play size={14} aria-hidden="true" />{t("rodSwing.audition")}
              </Button>
            </>}
            {type === "instrument" && range("gain", "prop.volume", 0, 1.5, 0.01)}
            {type === "sample" && <>
              <p className="inspector-resource-name">{sample?.name}</p>
              {sample?.source && <p className="field-help">
                {t(sample.source.quality === "preview" ? "ai.samplePreview" : "ai.sampleOriginal")}
                {" · "}{sample.source.license}{" · "}
                <a href={sample.source.url} target="_blank" rel="noopener noreferrer">
                  {t("ai.sampleSource")}: {sample.source.provider} / {sample.source.author}
                </a>
              </p>}
            </>}
            {type === "composition" && <>
              <p className="inspector-resource-name">{layer.name}</p>
              <p className="field-help">{t("composition.sourceInfo", layer.player.mix?.inputs.length ?? 0,
                layer.player.mix?.duration.toFixed(2) ?? "0")}</p>
            </>}
            {type === "composition" && <div className="inspector-source-actions">
              <button className="secondary" onClick={onEnter}>{t("content.edit")}</button>
            </div>}
          </InspectorSection>}
          {type === "synth" && <InspectorSection key={`synthesis:${sourceKind}`} id={`synthesis:${sourceKind}`}
            title={t("inspector.synthesis")}>
            {(layer.player.synth?.algorithm ?? "oscillator-v1") === "oscillator-v1" && <label className="text-field">
              <span>{t("prop.wave")}</span>
              <select value={layer.player.wave} onChange={e => onChange("wave", e.target.value)}>
                {["sine", "triangle", "saw", "square", "noise"].map(w => <option value={w} key={w}>{t(`wave.${w}`)}</option>)}
              </select>
            </label>}
            {authored && synthParameters(layer.player.synth).map(p=>{
              const field = p.bind === "duration" ? "generatorDuration" : p.bind;
              if (field) return <SynthParameterSlider key={p.variable} parameter={p} value={layerValue(effective,field) as number}
                disabled={!!boundControl(project,layer.id,field) || (field==="cutoff" && !!layer.automation?.cutoff?.length)}
                onChange={v=>onChange(field,v)}/>;
              return <Range exactValue key={p.variable} label={parameterLabel(p)} ends={p.ends}
              value={layer.player.synthValues?.[p.variable] ?? p.default} min={p.min} max={p.max} step={p.step}
              onChange={v=>onChange("synthValues",{...layer.player.synthValues,[p.variable]:v})}/>;})}
            {layer.player.synth?.program?.parameters.map(p => <label className="text-field" key={p.variable}>
              <span>{p.name}</span>
              <WorkbenchNumberInput label={p.name} value={layer.player.synthValues?.[p.variable] ?? p.default}
                min={p.min} max={p.max} step={p.step}
                onValueCommit={value => onChange("synthValues", { ...layer.player.synthValues, [p.variable]: value })} />
            </label>)}
            {!authored?.controls?.some(p=>p.bind==="duration") && range("generatorDuration", "inspector.generatorDuration", 0.01, Math.max(10, layer.player.duration), 0.01, "s")}
            {(authored ? Object.hasOwn(compileAuthoredSynth(authored.source).defaults,"freq")
              : layer.player.synth?.algorithm !== "oscillator-v1" || layer.player.wave !== "noise") && <>
              {range("frequency", "prop.frequency", 20, 20000, 1, "Hz")}
              {!authored && range("endFrequency", "prop.endFrequency", 20, 20000, 1, "Hz")}
            </>}
          </InspectorSection>}
          {type === "instrument" && sourceEditor && <InspectorSection id="notes" title={t("inspector.notes")}>
            {sourceEditor}
          </InspectorSection>}
          {type === "composition" && !!layer.player.mix?.controls?.some(c => !c.hidden && c.mappings.length) &&
            <InspectorSection id="composition-controls" title={t("inspector.compositionControls")}>
              {layer.player.mix.controls.filter(c => !c.hidden && c.mappings.length).map(c => {
                const driver = project.controls?.find(x => x.mappings.some(m =>
                  m.layerId === layer.id && m.parameter === "control" && m.controlId === c.id));
                return <div key={c.id}>
                  <Range label={c.name} value={effective.player.controlValues?.[c.id] ?? layer.player.mix?.controlValues?.[c.id] ?? c.defaultValue}
                    min={c.min} max={c.max} step={(c.max - c.min) / 1000} disabled={!!driver}
                    onChange={v => onChange("controlValues", { ...layer.player.controlValues, [c.id]: v })} />
                  {driver && <small>{t("pro.controlled", driver.name)}</small>}
                </div>;
              })}
            </InspectorSection>}
          <>
            <InspectorSection id="envelope" title={t("inspector.envelope")} defaultOpen={false}>
              {range("attack", "prop.attack", 0, Math.min(3, layer.player.duration), 0.001, "s")}
              {range("release", "prop.release", 0, Math.min(5, layer.player.duration), 0.001, "s")}
              {type !== "composition" && range("decay", "prop.decay", 0, 10, 0.1)}
            </InspectorSection>
            {type !== "composition" && <InspectorSection id="timbre" title={t("prop.timbre")} defaultOpen={false}>
              {range("cutoff", "prop.cutoff", 30, 22000, 10, "Hz")}
              {range("drive", "prop.drive", 0, 10, 0.1)}
            </InspectorSection>}
          </>
        </TabsContent>
        <TabsContent value="playback" keepMounted className="inspector-tab-content">
          <p className="inspector-tab-hint">{t("inspector.playbackHint")}</p>
          <InspectorSection id="placement" title={t("inspector.placement")} scope={t("inspector.placementScope")}>
            {range("start", "prop.start", 0, Math.max(project.duration, layer.start), 0.01, "s")}
            {range("duration", "player.playLength", 0.01, Math.max(project.duration, layer.duration), 0.01, "s")}
          </InspectorSection>
          <InspectorSection id="read-range" title={t("inspector.readRange")} scope={t("inspector.contentScope")}>
            <p className="field-help">{t("player.outputDuration", playerDuration(layer.player).toFixed(3))}</p>
            {range("sourceStart", "player.readStart", 0, Math.max(0, layer.sourceEnd - 0.001), 0.001, "s")}
            {range("sourceEnd", "player.readEnd", layer.sourceStart + 0.001, Math.max(layer.sourceEnd, playerDuration(layer.player)), 0.001, "s")}
            {hasReadOverflow(layer) && <div role="status"><p className="field-help">{t("player.overflow")}</p>
              <button onClick={onFitRange}>{t("player.fit")}</button></div>}
          </InspectorSection>
          <InspectorSection id="playback-mode" title={t("inspector.readMode")}>
            {range("speed", "prop.rate", 0.1, 4, 0.01, "×")}
            <p className="field-help">{t("prop.speedHint")}</p>
            <label className="check-field"><input type="checkbox" checked={layer.loop} onChange={e => onChange("loop", e.target.checked)} />{t("player.loop")}</label>
            <label className="check-field"><input type="checkbox" checked={layer.reverse} onChange={e => onChange("reverse", e.target.checked)} />{t("prop.reverse")}</label>
          </InspectorSection>
        </TabsContent>
        <TabsContent value="mix" keepMounted className="inspector-tab-content">
          <p className="inspector-tab-hint">{t("inspector.mixHint")}</p>
          <InspectorSection id="balance" title={t("inspector.balance")} scope={t("inspector.placementScope")}>
            {range("gain", "prop.volume", 0, 1.5, 0.01)}
            {range("pan", "prop.pan", -1, 1, 0.01)}
          </InspectorSection>
          <InspectorSection id="effects" title={t("inspector.effects")} scope={t("inspector.contentScope")}>
            <p className="field-help">{t("inspector.effectsHint")}</p>
            {postProcessing}
          </InspectorSection>
        </TabsContent>
        <TabsContent value="automation" keepMounted className="inspector-tab-content">
          <p className="inspector-tab-hint">{t("inspector.automationHint")}</p>
          <AutomationEditor key={`automation-${layer.id}-${type}`} embedded layer={layer} project={project}
            onChange={v => onChange("automation", v)} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
