import { useState } from "react";
import { Button, WorkbenchSlider } from "@momo/workbench/react";
import { RotateCcw } from "lucide-react";
import { t } from "../i18n";
import type { Project } from "../model";

export function RecipeControls({project,onChange}:{project:Project;onChange:(p:Project)=>void}) {
  const [drag,setDrag] = useState<{base:Project;id:string;value:number}>();
  const controls = project.controls?.filter(c=>!c.hidden && c.id.startsWith("recipe-"));
  if (!controls?.length) return null;
  const values = project.controlValues ?? {};
  return <section className="recipe-controls" aria-label={t("recipe.title")}>
    {controls.map(c=>{
      const current = values[c.id] ?? c.defaultValue;
      const value = drag?.base===project && drag.id===c.id ? drag.value : current;
      return <div key={c.id}>
        <div><span>{c.name}</span><output>{Number(value.toFixed(2))}</output></div>
        <WorkbenchSlider label={c.name} min={c.min} max={c.max} step={(c.max-c.min)/100}
          value={value} onValueChange={v=>setDrag({base:project,id:c.id,value:v})}
          onValueCommit={v=>{
            setDrag(undefined);
            if ((!drag || drag.base===project) && current!==v)
              onChange({...project,controlValues:{...values,[c.id]:v}});
          }}/>
      </div>;
    })}
    <Button size="icon-sm" variant="ghost" aria-label={t("recipe.reset")} title={t("recipe.reset")}
      disabled={!controls.some(c=>values[c.id]!==undefined && values[c.id]!==c.defaultValue)}
      onClick={()=>{
        const next = {...values};
        for(const c of controls) delete next[c.id];
        onChange({...project,controlValues:next});
      }}><RotateCcw size={14}/></Button>
  </section>;
}
