import { makeProject, makeLayer, parseProject, type LayerInit } from "../model";
import { defaultImpactParameters, setImpactMaterial, setImpactStriker } from "../impactPhysical";
import type { Macro, Parameter } from "../advanced";

// Procedural starting points. Persist only standard layers and macro mappings,
// so a saved work remains fully editable without this recipe or a subscription.
export const recipes = ["step", "sword", "spell", "blast", "reward"] as const;
export type Recipe = typeof recipes[number];
export const recipeMessages: Record<string,[string,string]> = {
  "recipe.title":["组合音效","Layered effects"],
  "recipe.reset":["恢复默认","Reset controls"],
  "recipe.step":["行走脚步","Footstep"],
  "recipe.sword":["挥剑命中","Sword strike"],
  "recipe.spell":["蓄力法术","Charged spell"],
  "recipe.blast":["爆炸冲击","Explosion"],
  "recipe.reward":["宝物拾取","Treasure pickup"],
  "recipe.weight":["步重","Weight"], "recipe.sole":["鞋底硬度","Sole hardness"],
  "recipe.gait":["步伐快慢","Stride speed"], "recipe.floor":["木板 → 石面","Wood → stone"],
  "recipe.mass":["剑身重量","Blade weight"], "recipe.edge":["锋利度","Sharpness"],
  "recipe.speed":["挥动速度","Swing speed"], "recipe.target":["软目标 → 金属","Soft → metal"],
  "recipe.element":["炽热 → 冰晶","Fire → frost"], "recipe.energy":["能量","Energy"],
  "recipe.size":["规模","Scale"], "recipe.charge":["蓄力时间","Charge time"],
  "recipe.force":["冲击力","Impact"], "recipe.distance":["距离","Distance"],
  "recipe.debris":["碎片量","Debris"], "recipe.room":["空间大小","Space"],
  "recipe.rarity":["稀有度","Rarity"], "recipe.bright":["清脆度","Clarity"],
  "recipe.rise":["上扬幅度","Pitch lift"], "recipe.shimmer":["余韵","Shimmer"],
  "recipe.heel":["脚跟着地","Heel contact"], "recipe.toe":["前掌落地","Forefoot"],
  "recipe.board":["木板共鸣","Floorboard"], "recipe.stone":["石面轻碰","Stone contact"],
  "recipe.scuff":["鞋底摩擦","Sole scuff"], "recipe.body":["低频冲击","Thump"],
  "recipe.swing":["挥动气流","Air displacement"], "recipe.slash":["刀锋破空","Edge hiss"],
  "recipe.strike":["撞击","Contact"], "recipe.ring":["剑身振动","Blade ring"],
  "recipe.spark":["火花","Spark"], "recipe.windup":["能量聚集","Energy build"],
  "recipe.air":["气流","Gust"], "recipe.burst":["能量释放","Release"],
  "recipe.ember":["火焰","Flame"], "recipe.ice":["冰晶","Ice crystals"],
  "recipe.flash":["爆裂","Crack"], "recipe.rumble":["轰鸣","Rumble"],
  "recipe.scatter":["碎片弹落","Falling debris"], "recipe.reflection":["远处回声","Reflection"],
  "recipe.touch":["拾取触点","Contact click"], "recipe.glow":["光晕","Glow"],
  "recipe.chime":["亮音","Chime"], "recipe.glint":["星光","Glint"],
};

export function effectRecipe(id:Recipe, locale:"zh"|"en"="zh") {
  const word = (key:string)=>recipeMessages["recipe."+key][locale==="en"?1:0];
  const p = makeProject(word(id));
  const controls: Macro[] = [];
  const add = (key:string,start:number,duration:number, gain:number, spec:LayerInit, label = key) =>
    p.inputs.push(makeLayer({id:key, name:word(label), start,duration,gain,noiseSeed:3773+p.inputs.length*983,
      attack:0.001, release:Math.min(duration*0.55,0.085), decay:3,...spec}));
  const noise = (key:string,start:number,duration:number,gain:number,cutoff:number,decay:number,attack=0.001,label=key) =>
    add(key,start,duration,gain,{wave:"noise",cutoff,decay,attack},label);
  const tone = (key:string,start:number,duration:number,gain:number,frequency:number,endFrequency:number,decay:number,label=key) =>
    add(key,start,duration,gain,{frequency,endFrequency,decay},label);
  type Binding = [layer:string,param:Parameter,min:number,max:number];
  const knob = (key:string,defaultValue:number,...bindings:Binding[])=>{
    controls.push({id:"recipe-"+key,name:word(key),min:0,max:100,defaultValue,
      mappings:bindings.map(([layerId,parameter,low,high])=>({layerId,parameter,low,high}))});
  };
  const wood = {...setImpactStriker(setImpactMaterial(defaultImpactParameters(),"wood"),"rubber"),
    lengthMm:1150,widthMm:590,thicknessMm:19,damping:5.4,room:0.15,force:5,
    contactMode:"fixed" as const,contactMs:0.61,headMassG:50,tipRadiusMm:20};
  switch (id) {
    case "step": {
      p.duration=0.32;
      add("board",0.003,0.26,1.4,{type:"impact",impact:wood,decay:0});
      add("stone",0.002,0.14,0.3,{type:"impact",impact:{
        ...setImpactMaterial(wood,"granite"),contactMs:0.32,lengthMm:510,widthMm:390,thicknessMm:32,damping:5},decay:0});
      noise("heel",0,0.072,0.42,1200,5);
      noise("scuff",0.022,0.17,0.07,3400,2,0.032);
      noise("toe",0.08,0.12,0.32,790,4,0.004);
      tone("body",0.003,0.155,0.21,121,57,5);
      knob("weight",52,["body","gain",0.045,0.42],["body","frequency",168,89],["heel","gain",0.22,0.68]);
      knob("sole",48,["heel","cutoff",430,5000],["scuff","gain",0.025,0.16],["toe","cutoff",340,1900]);
      knob("floor",17,["board","gain",1.5,0],["stone","gain",0,1.45],["scuff","cutoff",1400,6100]);
      knob("gait",54,["toe","start",0.136,0.037],["scuff","attack",0.059,0.009],["toe","decay",2.5,6]);
      break;
    }
    case "sword": {
      p.duration=0.96;
      add("swing",0,0.37,0.7,{type:"rodSwing",rodSwing:{diameterMm:19,speedMps:18},decay:0,release:0.02});
      noise("slash",0.03,0.26,0.36,4300,2.2,0.085);
      noise("strike",0.18,0.113,0.63,3800,7);
      tone("body",0.18,0.221,0.47,221,51,6);
      tone("ring",0.18,0.72,0.21,1359,1353,6);
      tone("spark",0.18,0.325,0.10,3209,3190,6);
      knob("mass",53,["swing","rodSwing.diameterMm",11,39],["body","frequency",345,120],["body","gain",0.16,0.65]);
      knob("edge",63,["slash","cutoff",800,7500],["strike","cutoff",1100,8400],["spark","frequency",2140,3950]);
      knob("speed",62,["swing","rodSwing.speedMps",11,24],["slash","attack",0.147,0.046],
        ...["strike","body","ring","spark"].map((k):Binding=>[k,"start",0.235,0.115]));
      knob("target",57,["ring","gain",0.007,0.29],["spark","gain",0,0.155],["ring","decay",10,3.5]);
      break;
    }
    case "spell": {
      p.duration=1.83;
      add("windup",0,0.62,0.17,{frequency:175,endFrequency:978,attack:0.42,release:0.19,decay:0});
      noise("air",0,0.69,0.45,2200,0.6,0.43);
      tone("burst",0.46,0.43,0.45,252,45,6);
      noise("ember",0.46,0.89,0.52,1700,4);
      tone("ice",0.46,0.91,0.15,1679,1522,4);
      tone("glint",0.51,0.87,0.09,2699,2705,5);
      knob("element",74,["ember","gain",0.93,0.14],["ice","gain",0,0.16],["glint","gain",0,0.12],["air","cutoff",730,4600]);
      knob("energy",65,["windup","endFrequency",527,1389],["burst","gain",0.18,0.6],["air","gain",0.19,0.57]);
      knob("size",50,["burst","frequency",405,117],["ember","decay",8,2.5],["ice","decay",9,3]);
      knob("charge",50,["windup","attack",0.19,0.53],["air","attack",0.24,0.6],
        ["burst","start",0.23,0.6],["ember","start",0.23,0.6],["ice","start",0.23,0.6],["glint","start",0.28,0.65]);
      break;
    }
    case "blast": {
      p.duration=1.95;
      noise("flash",0,0.12,0.84,6600,6);
      tone("body",0.005,0.53,0.55,137,33,5);
      noise("rumble",0.002,1.73,1.5,940,4,0.014);
      noise("reflection",0.18,1.42,0.53,650,4,0.082);
      const fragments:Binding[]=[];
      for(const [i,time] of [0.052,0.113,0.195,0.226,0.32,0.469,0.573,0.79].entries()) {
        const key="shard"+i;
        noise(key,time,0.048+i*0.009,0.26,2500+(i*2113)%5000,6,0.0005,"scatter");
        p.inputs.at(-1)!.pan=(i%2===0?1:-1)*(0.15+0.075*i);
        fragments.push([key,"gain",0,0.59-0.048*i]);
      }
      knob("force",66,["body","gain",0.24,0.71],["body","frequency",198,109],["rumble","gain",0.43,1.5]);
      knob("distance",22,["flash","cutoff",9700,320],["rumble","cutoff",1500,211],["flash","gain",0.96,0.08]);
      knob("debris",63,...fragments);
      knob("room",56,["reflection","gain",0,0.98],["reflection","start",0.046,0.29],["reflection","decay",9,2.5]);
      break;
    }
    case "reward": {
      p.duration=0.74;
      noise("touch",0,0.037,0.21,5300,5);
      tone("glow",0,0.2,0.32,848,1040,4.6);
      tone("chime",0.072,0.54,0.31,1550,1550,4);
      tone("glint",0.117,0.6,0.12,3121,3121,4.3);
      knob("rarity",53,["glint","gain",0,0.18],["glint","start",0.065,0.134],["glow","gain",0.155,0.37]);
      knob("bright",61,["touch","cutoff",670,8900],["touch","gain",0.029,0.31],["chime","attack",0.021,0.001]);
      knob("rise",48,["chime","frequency",1060,2110],["chime","endFrequency",1060,2110],
        ["glint","frequency",2127,4234],["glint","endFrequency",2127,4234]);
      knob("shimmer",57,["glint","decay",9,2.6],["chime","decay",9,2.8]);
      break;
    }
    default: throw Error("Unknown effect recipe");
  }
  return parseProject({...p,controls});
}
