import { describe, expect, it } from 'vitest';
import { reconcileAdvanced, resolveControls, type Macro } from '../src/advanced';
import { renderProject } from '../src/engine';
import { exportWav } from '../src/exportAudio';
import { makeComposition, makeLayer, makeProject, makeRodSwingLayer, parseProject, patchLayer, withLayerValue } from '../src/model';
import { packProject, unpackProject } from '../src/resourcePackage';
import { defaultRodSwingParameters, describeRodSwing, renderRodSwing } from '../src/rodSwing';
import { generationMethod, resourceFromProject } from '../src/soundResources';

describe('rod swing source', () => {
  const standard = defaultRodSwingParameters();
  it('reproduces the auditioned 48 kHz reference and crops without changing the sweep trajectory', () => {
    const full = renderRodSwing(standard, 48000);
    const description = describeRodSwing(standard);
    expect(full.length).toBe(Math.round(48000 * description.duration));
    // Independently captured from the approved lab at seed 2017.
    const reference = [[2670,-0.000358254532], [5661,0.001654231222], [9911,-0.0557934865],
      [10367,-0.1015679315], [11028,0.0786087811], [13019,0.0126523003], [17000,0.000362518854]];
    for (const [frame, value] of reference) expect(full[frame]).toBeCloseTo(value, 8);
    const cut = renderRodSwing(standard, 48000, 2017, 0.24638);
    expect(cut.length % 24).not.toBe(0);
    expect(cut).toEqual(full.slice(0,cut.length));
    expect(renderRodSwing(standard, 48000, 2018)[10367]).not.toBe(full[10367]);
    expect(describeRodSwing({...standard, speedMps:8}).duration).toBeCloseTo(description.duration * 2);
    expect(describeRodSwing({...standard, diameterMm:13.5}).tipFrequencyHz).toBeCloseTo(description.tipFrequencyHz * 2);
  });

  it('tracks natural length on edits and retains independent timeline trims and explicit generator length', () => {
    const layer = makeRodSwingLayer('Rod');
    expect(layer.player.noiseSeed).toBe(2017);
    const slower = withLayerValue(layer, 'rodSwing.speedMps', 8);
    expect(slower.duration).toBeCloseTo(layer.duration * 2);
    expect(slower.sourceEnd).toBe(slower.player.duration);
    expect(layer.player.rodSwing).toEqual(standard);
    const trimmed = patchLayer(layer, {sourceStart:0.01, sourceEnd:0.21, duration:0.2});
    const adjusted = patchLayer(trimmed, {player:{rodSwing:{...standard, speedMps:8}}});
    expect(adjusted).toMatchObject({duration:0.2,sourceStart:0.01,sourceEnd:0.21,player:{duration:slower.player.duration}});
    const explicit = withLayerValue(layer, 'generatorDuration', 1.75);
    expect(withLayerValue(explicit, 'rodSwing.speedMps', 8).player.duration).toBe(1.75);
  });

  it('keeps the lowest speed audible above the bass range while retaining a softer pass', () => {
    const rate = 48000;
    for (const diameterMm of [10, 27, 40]) {
      const slow = renderRodSwing({ diameterMm, speedMps: 6 }, rate);
      const normal = renderRodSwing({ diameterMm, speedMps: 16 }, rate);
      const peak = (samples: Float32Array) => samples.reduce((level, x) => Math.max(level, Math.abs(x)), 0);
      expect(peak(slow)).toBeGreaterThan(0.035);
      expect(peak(slow)).toBeLessThan(peak(normal));
      const lowAmount = 1 - Math.exp(-2 * Math.PI * 220 / rate);
      const highAmount = 1 - Math.exp(-2 * Math.PI * 1900 / rate);
      let low = 0, band = 0, energy = 0;
      for (const sample of slow) {
        low += lowAmount * (sample - low);
        band += highAmount * (sample - low - band);
        energy += band * band;
      }
      expect(Math.sqrt(energy / slow.length)).toBeGreaterThan(0.0015);
    }
  });

  it('saves a portable cropped layer whose waveform, mixed samples and WAV survive reopening', async () => {
    const layer = makeLayer({id:'swing',type:'rodSwing',start:0.03,sourceStart:0.1,sourceEnd:0.3,
      duration:0.2,pan:-1,noiseSeed:37,player:{duration:0.5}});
    const project = {...makeProject('Air'),duration:0.35,inputs:[layer]};
    const saved = await unpackProject(await packProject(project));
    expect(saved.inputs[0].player.rodSwing).toEqual(standard);
    expect(saved.assets).toEqual({});
    expect(generationMethod(resourceFromProject(saved))).toBe('synth');
    const rate = 8000;
    const clip = renderRodSwing(standard,rate,37).slice(800,2400);
    const result = renderProject(saved,rate);
    expect(result.processedLayers![JSON.stringify(['swing'])]).toEqual(clip);
    expect(result.left.slice(240,1840)).toEqual(clip);
    expect(result.right.every(x=>x===0)).toBe(true);
    expect(exportWav(result,false)).toEqual(exportWav(renderProject(project,rate),false));
    const padded = renderProject({...project,duration:1,inputs:[makeLayer({type:'rodSwing',player:{duration:1}})]},rate);
    const tail = padded.left.slice(Math.round(describeRodSwing(standard).duration*rate));
    expect(tail.length).toBeGreaterThan(0);
    expect(tail.every(x=>x===0)).toBe(true);
  });

  it('validates saved parameters, macro targets, and the full project synthesis budget', () => {
    const layer = makeRodSwingLayer('Rod');
    const project = {...makeProject('Rod'),inputs:[layer]};
    expect(()=>makeLayer({player:{type:'rodSwing',rodSwing:null as never}})).toThrow();
    for (const value of [undefined,null,{},[27,16],{...standard, speedMps:'16'}, {...standard, diameterMm:41},
      {...standard, speedMps:NaN}, {...standard, extra:1}]) {
      expect(()=>parseProject({...project,inputs:[{...layer, player:{...layer.player,rodSwing:value}}]})).toThrow();
    }
    const macro: Macro = {id:'speed',name:'Swing speed',min:0,max:1,defaultValue:0.5,
      mappings:[{layerId:layer.id,parameter:'rodSwing.speedMps',low:6,high:24}]};
    const controlled = resolveControls(parseProject({...project,controls:[macro]}),{speed:1});
    expect(controlled.inputs[0].player.rodSwing?.speedMps).toBe(24);
    expect(controlled.inputs[0].duration).toBeCloseTo(describeRodSwing({...standard,speedMps:24}).duration);
    expect(layer.player.rodSwing?.speedMps).toBe(16);
    expect(()=>parseProject({...project, controls:[macro],inputs:[makeLayer({id:layer.id})]})).toThrow();
    expect(()=>parseProject({...project, controls:[{...macro,mappings:[{...macro.mappings[0],high:24.1}]}]})).toThrow();
    const group = makeComposition(makeProject('Nested'));
    const cutoff: Macro = {...macro,mappings:[{layerId:group.id,parameter:'cutoff',low:500,high:4000}]};
    const previous = parseProject({...project,inputs:[group],controls:[cutoff]});
    expect(reconcileAdvanced(previous).controls?.[0].mappings).toEqual(cutoff.mappings);
    const slow = Array.from({length:9},()=>makeLayer({type:'rodSwing',rodSwing:{...standard,speedMps:6}}));
    expect(()=>renderProject({...project,duration:1.2,inputs:slow},192000)).toThrow('error.renderBudget');
  });
});
