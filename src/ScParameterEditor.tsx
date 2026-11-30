import { useEffect, useState } from "react";
import { Button, WorkbenchNumberInput, WorkbenchSlider } from "@momo/workbench/react";
import { Pencil } from "lucide-react";
import { SynthParameterEnds } from "./SynthParameterSlider";
import { t } from "./i18n";
import type { SynthParameter } from "./synthesizers";
import type { AuthoredProgram } from "./supercollider/program";
import { compileAuthoredSynth } from "./supercollider/authoredSynth";
import { addScParameter, authoredParameters, parseScControls, SC_NUMBER_LIMIT, withScDefaults, type ScControl } from "./supercollider/parameters";

export function parameterLabel(p: SynthParameter) {
  if (p.name) return p.name;
  switch (p.variable) {
    case "strikePosition": case "ringAmount": case "breathAmount": case "blowPressure":
      return t('resources.'+p.variable);
    case "brightness": return t("resources.brightness");
    case "tail": return t("resources.scTail");
    case "amp": return t("resources.scAmplitude");
    default: return p.variable;
  }
}

function ParameterRow({parameter:p, onValue, onSettings}: {
  parameter:SynthParameter; onValue:(value:number)=>void; onSettings:(settings:ScControl)=>void;
}) {
  const label = parameterLabel(p);
  const [value,setValue] = useState(p.default);
  useEffect(()=>setValue(p.default),[p.default]);
  const update = (patch:Partial<ScControl>) => {
    const {default: _default, ...settings} = p;
    onSettings({...settings,...patch});
  };
  return <div className="sc-parameter-row">
    <div className="sc-parameter-value">
      <label className="sc-parameter-alias" title={t("resources.scAliasFor",p.variable)}>
        <input key={p.name} aria-label={t("resources.scAliasFor",p.variable)} defaultValue={p.name}
          placeholder={label} maxLength={120}
          onBlur={e=>{const name=e.target.value.trim(); e.target.value=name; if(name!==p.name)update({name});}}
          onKeyDown={e=>{
            if(e.nativeEvent.isComposing || e.nativeEvent.keyCode===229) return;
            if(e.key==="Enter"){e.preventDefault();e.currentTarget.blur();}
            if(e.key==="Escape"){e.preventDefault();e.stopPropagation();e.currentTarget.value=p.name;e.currentTarget.blur();}
          }}/>
        <Pencil size={13} aria-hidden="true"/>
      </label>
      <div>
        <WorkbenchSlider label={t("control.slider",label)} value={value} min={p.min} max={p.max} step={p.step}
          onValueChange={setValue} onValueCommit={onValue}/>
        <SynthParameterEnds ends={p.ends}/>
      </div>
      <WorkbenchNumberInput label={t("resources.scDefaultFor",label)} value={p.default} min={p.min} max={p.max} step={p.step} onValueCommit={onValue}/>
    </div>
    <details><summary>{t("resources.scConfigure",p.variable)}</summary>
      <div className="sc-parameter-options">
        {(["min","max","step"] as const).map(key=><label key={key} className="resource-field"><span>{t("resources."+key)}</span>
          <WorkbenchNumberInput label={t("resources."+key)} value={p[key]}
            min={key==="max"?Math.max(p.default,p.min+p.step):key==="step"?Number.EPSILON:-SC_NUMBER_LIMIT}
            max={key==="min"?Math.min(p.default,p.max-p.step):key==="step"?Math.min(SC_NUMBER_LIMIT,p.max-p.min):SC_NUMBER_LIMIT}
            step="any" onValueCommit={n=>update({[key]:n})}/>
        </label>)}
      </div>
    </details>
  </div>;
}

export function ScParameterEditor({program,instrument=false,onProgram,onSource,onError}: {
  program:AuthoredProgram; instrument?:boolean; onProgram:(next:AuthoredProgram)=>void; onSource:(source:string)=>void; onError:(error:unknown)=>void;
}) {
  const [adding,setAdding] = useState(false), [variable,setVariable] = useState("");
  const [alias,setAlias] = useState("");
  const compiled = compileAuthoredSynth(program.source);
  const parameters = authoredParameters(program);
  const applySettings = (target:AuthoredProgram, next:ScControl) => {
    const controls = [...(target.controls ?? []).filter(p=>p.variable!==next.variable),next];
    onProgram({...target,controls:parseScControls(controls,target.source)});
  };
  const editDefault = (key:string,value:number) => {
    try {
      const source = withScDefaults(program.source,{[key]:value});
      if (source===program.source) return;
      const parameter = parameters.find(p=>p.variable===key);
      if (parameter && !program.controls?.some(p=>p.variable===key)) {
        const {variable,name,min,max,step} = parameter;
        onProgram({...program,source,controls:[...(program.controls ?? []),{variable,name,min,max,step}]});
      } else onSource(source);
    }
    catch(e) { onError(e); }
  };
  const add = () => {
    try {
      const key = variable.trim(), name = alias.trim();
      const next = {...program,source:addScParameter(program.source,key)};
      if (name) {
        const parameter = authoredParameters(next).find(p=>p.variable===key)!;
        applySettings(next,{...parameter,name});
      } else onProgram(next);
      setAdding(false); setVariable(""); setAlias("");
    } catch(e) { onError(e); }
  };
  return <section className="sc-parameters" aria-label={t("resources.scParameters")}>
    <header><h3>{t("resources.scParameters")}</h3>
      <Button size="sm" variant="outline" aria-expanded={adding} onClick={()=>setAdding(!adding)}>{t("resources.addParameter")}</Button>
    </header>
    {adding&&<div className="sc-new-parameter" onKeyDown={e=>{
      if(e.key==="Enter" && e.target instanceof HTMLInputElement && !e.nativeEvent.isComposing && e.nativeEvent.keyCode!==229) {
        e.preventDefault(); if(variable.trim())add();
      }
    }}><label className="resource-field"><span>{t("resources.scVariable")}</span>
      <input autoFocus placeholder="shimmer" value={variable} maxLength={32} onChange={e=>setVariable(e.target.value)}/></label>
      <label className="resource-field"><span>{t("resources.scAliasOptional")}</span>
        <input placeholder={t("resources.scAliasExample")} value={alias} maxLength={120} onChange={e=>setAlias(e.target.value)}/>
      </label>
      <Button size="sm" variant="outline" disabled={!variable.trim()} onClick={add}>{t("resources.scDeclare")}</Button>
      <small>{t("resources.scDeclareHint")}</small></div>}
    {parameters.map(p=><ParameterRow key={p.variable} parameter={p} onValue={v=>editDefault(p.variable,v)} onSettings={next=>{
      try {applySettings(program,next);} catch(e) {onError(e);}
    }}/>)}
    {!instrument&&(["freq","life"] as const).some(key=>Object.hasOwn(compiled.defaults,key) && !parameters.some(p=>p.variable===key))&&<details>
      <summary>{t("resources.scPlaybackDefaults")}</summary><div className="resource-metadata">
        {(["freq","life"] as const).filter(key=>Object.hasOwn(compiled.defaults,key) && !parameters.some(p=>p.variable===key)).map(key=>{
          const label=t(key==="freq"?"resources.scPitch":"resources.scLength");
          return <label key={key} className="resource-field"><span>{label}</span>
            <WorkbenchNumberInput label={label} value={compiled.defaults[key]} min={key==="freq"?20:0.1} max={key==="freq"?20000:30}
              step={key==="freq"?1:0.01} onValueCommit={v=>editDefault(key,v)}/></label>;
        })}
      </div></details>}
  </section>;
}
