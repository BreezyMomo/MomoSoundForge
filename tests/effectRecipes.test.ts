import { expect, it } from "vitest";
import { effectRecipe, recipes } from "../src/studio/effectRecipes";
import { renderProject, encodeWav } from "../src/engine";
import { packProject, unpackProject } from "../src/resourcePackage";
import { generateVariants } from "../src/aiCapabilities";
import { parseProject, projectForSave } from "../src/model";
import { validateAdvanced } from "../src/advanced";

it.each(recipes)("reopens the editable %s mix and keeps each macro audible",async id=>{
  const p=effectRecipe(id), en=effectRecipe(id,"en");
  const restored=await unpackProject(await packProject(p));
  expect(restored.controls?.length).toEqual(4);
  expect(restored.name).not.toBe(en.name);
  const raw=renderProject(p);
  expect(raw.gainReduction).toBe(1);
  expect(raw.rms).toBeGreaterThan(0.02);
  const wav=new Uint8Array(encodeWav(raw));
  for(const work of [en,restored]) {
    const again=new Uint8Array(encodeWav(renderProject(work)));
    expect(again.length).toBe(wav.length);
    expect(wav.every((x,i)=>x===again[i])).toBe(true);
  }
  for(const control of restored.controls!) {
    const [min,max]=[0,100].map(value=>{
      const version={...restored,controlValues:{[control.id]:value}};
      validateAdvanced(version);
      return renderProject(version);
    });
    expect(max.left.some((v,i)=>Math.abs(v-min.left[i])>0.001), control.id).toBe(true);
    expect([min,max].every(r=>Number.isFinite(r.peak)&&r.peak<=1&&r.rms>0)).toBe(true);
  }
  const variants=generateVariants(p,{count:2,preserve:["pan","pitch"]});
  expect(variants[0].inputs.map(x=>x.pan)).toEqual(p.inputs.map(x=>x.pan));
  expect(()=>parseProject(projectForSave(variants[1]))).not.toThrow();
},15000);
