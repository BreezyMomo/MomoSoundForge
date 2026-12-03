import { makeProject, makeLayer, makeComposition, rng, type Project, type PlayerInput } from './model';
import { BASIC_SYNTH, type SynthDefinition } from './synthesizers';
import { normalizeWater, waterSeed, type WaterScene } from './waterParameters';
const activeSeconds = 2;
const releaseSeconds = 0.32;
const dryDefaults = { ...BASIC_SYNTH.defaults, frequency: 440, endFrequency: 440, attack: 0, release: 0, decay: 0, cutoff: 22000 };
// van den Doel, equation (3), expressed in millimetres.
const damping = '(130/radius+227.684/(radius*sqrt(radius)))';
const bubble: SynthDefinition = {
  schema: 'momo.synth/v1', id: 'water.study.bubble', name: '气泡 · 阻尼振荡',
  algorithm: 'expression-v1', defaults: dryDefaults, program: {
    expression: '(1-exp(-3500*t))*exp(-t*'+damping+')*sin(2*pi*3260*t/radius*(1+0.5*rise*'+damping+'*t))',
    parameters: [
      {variable: 'radius', name: '气泡半径 (mm)', min: 0.25, max: 9, step: 0.01, default: 2.4},
      {variable: 'rise', name: '一个衰减时间内的相对升调', min: 0, max: 0.35, step: 0.01, default: 0.10},
    ],
  },
};
const contact: SynthDefinition = {
  schema: 'momo.synth/v1', id: 'water.study.contact', name: '水面短瞬态', algorithm: 'expression-v1',
  defaults: dryDefaults, program: {
    expression: 'noise()*(1-exp(-2800*t))*exp(-t*340)+0.12*sin(2*pi*920*t)*exp(-230*t)', parameters: [],
  },
};
type Event = { start: number; radius: number; gain: number; pan: number; rise: number; name: string };
const rounded = (x: number) => Math.round(x * 10000) / 10000;
function voice(event: Event, id: string): PlayerInput {
  return makeLayer({id, name:event.name, type:'synth', synth:bubble, ...dryDefaults,
    synthValues:{radius:event.radius, rise:event.rise}, duration:releaseSeconds,
    start:event.start, gain:event.gain, pan:event.pan, noiseSeed:waterSeed});
}
function work(name: string, duration: number, inputs: PlayerInput[]): Project {
  return {...makeProject(name), seed:waterSeed, duration:rounded(duration), inputs};
}
function drop(radius: number, seed: number): Project {
  const events: Event[] = [
    {name:'主气泡', start:0.029, radius, gain:0.71, pan:0, rise:0.10},
    {name:'细泡 1', start:0.040, radius:rounded(radius*0.43), gain:0.10, pan:-0.14, rise:0.055},
    {name:'细泡 2', start:0.067, radius:rounded(radius*0.58), gain:0.067, pan:0.11, rise:0.14},
  ];
  const tick = makeLayer({id:'entry', name:'入水瞬态', synth:contact, ...dryDefaults,
    duration:0.030, gain:0.20, cutoff:4200, noiseSeed:seed});
  return work('水滴入水',0.42,[tick, ...events.map((e,i)=>voice(e,'drop-'+i))]);
}
function stream(radius: number, density: number, seed: number): Project {
  const random = rng(seed);
  const count = Math.round(activeSeconds*density);
  let elapsed = 0;
  const events: Event[] = [];
  for (let i=0; i<count; i++) {
    const gap = (0.30 - Math.log(1-random())*0.82)*(0.85+0.32*Math.sin(i*0.86));
    elapsed += gap;
    const factor = Math.exp(0.95*(random()-0.5));
    events.push({name:'气泡 '+(i+1), start:elapsed, radius:rounded(Math.min(9,radius*factor)),
      gain:rounded((0.31+0.31*random())*factor**0.72), pan:rounded((random()-0.5)*0.50), rise:rounded(0.05+0.16*random())});
  }
  for (const e of events) e.start=rounded(0.014+(e.start/elapsed)*(activeSeconds-0.035));
  const groups: PlayerInput[] = [];
  for (let at=0; at<count; at+=12) {
    const segment=events.slice(at,at+12), offset=segment[0].start;
    const inputs=segment.map((e,i)=>voice({...e,start:rounded(e.start-offset)},'bubble-'+(at+i+1)));
    const duration=rounded(inputs.at(-1)!.start+releaseSeconds);
    const group=work('气泡 '+(at+1)+'–'+(at+segment.length),duration,inputs);
    groups.push(makeComposition(group,{id:'events-'+at,start:offset}));
  }
  return work('咕噜冒泡',activeSeconds+releaseSeconds,groups);
}

export function waterProject(type: WaterScene, value: unknown, seed: number): Project {
  const parameters = normalizeWater(value);
  return type === 'waterDrop' ? drop(parameters.radiusMm, seed)
    : stream(parameters.radiusMm, parameters.density, seed);
}
