import { playerDuration, sourceTime, mixTail } from "./playerPlayback";
import { effectTail, MAX_RENDER_SAMPLES } from "./nodeEffects";
import { renderImpact } from "./impactPhysical";
import { isWaterScene } from "./waterParameters";
import { waterProject } from "./waterSound";
import { renderRodSwing } from "./rodSwing";
import { isFoleyScene } from "./foleyParameters";
import { renderFoley } from "./foleySound";
import { mixScNotes } from "./supercollider/performance";
import { compileAuthoredSynth } from "./supercollider/authoredSynth";
import { renderScore } from "./instruments";
import { synthSample, expressionVoice, playerSynthValues } from "./synthesizers";
import { compileExpression } from './synthExpression';
import { sampleFrames, embeddedFrames } from './sampleReference';
import { resolveControls, curveValue, processEffects } from "./advanced";
import {
  SAMPLE_RATE,
  clamp,
  decodeSamples,
  rng,
  stableHash,
  type PlayerInput,
  type Project,
  type RenderResult,
  type SampleAsset,
  MAX_COMPOSITION_DEPTH,
  MAX_TOTAL_LAYERS,
} from "./model";
const sampleCache = new WeakMap<SampleAsset, Float32Array[]>();
function samples(asset: SampleAsset) {
  if (asset.reference && embeddedFrames(asset) < sampleFrames(asset)) throw Error('error.sampleUnavailable');
  const cached = sampleCache.get(asset);
  if (cached) return cached;
  const data = asset.channels.map(decodeSamples);
  sampleCache.set(asset, data);
  return data;
}
type MixPlan = {
  project: Project;
  length: number;
  layers: {
    clip: PlayerInput;
    frames: number;
    extra: number;
    neutralMix: boolean;
    child?: MixPlan;
    water?: MixPlan;
  }[];
};

// Account for all sources, reads and effect tails before allocating any audio.
// The same plan is used to preflight edits and to size the renderer's buffers.
function planRender(project: Project, sampleRate: number) {
  if (!Number.isFinite(sampleRate) || sampleRate < 100 || sampleRate > 192000)
    throw Error("error.renderBudget");
  const solos: string[][] = [];
  let remaining = MAX_RENDER_SAMPLES, inputs = 0;
  const reserve = (samples: number) => {
    if (!Number.isSafeInteger(samples) || samples < 0 || samples > remaining)
      throw Error("error.renderBudget");
    remaining -= samples;
  };
  const visit = (p: Project, depth: number, path: string[], audible: boolean): MixPlan => {
    inputs += p.inputs.length;
    if (depth > MAX_COMPOSITION_DEPTH || inputs > MAX_TOTAL_LAYERS)
      throw Error("error.renderBudget");
    const mix = resolveControls(p);
    const seconds = depth === 0 ? mix.duration
      : Math.max(mix.duration, ...mix.inputs.map(l => l.start + l.duration)) + mixTail(mix);
    const length = Math.max(1, Math.ceil(seconds * sampleRate));
    reserve(length * 4); // Stereo mix and its trimmed result.
    const layers = mix.inputs.map(clip => {
      const { player } = clip;
      const frames = Math.round((player.duration ?? clip.duration) * sampleRate);
      reserve(frames * 5); // Stereo source, voice buffers and per-frame work.
      const own = [...path, clip.id], enabled = audible && !clip.muted;
      if (enabled && clip.solo) solos.push(own);
      if (player.type === "composition" && !player.mix) throw Error("Missing nested audio");
      const child = player.type === "composition" && player.mix
        ? visit(resolveControls(player.mix, player.controlValues), depth + 1, own, enabled)
        : undefined;
      const water = isWaterScene(player.type)
        ? visit(waterProject(player.type, player.water, player.noiseSeed), 0, own, false)
        : undefined;
      const extra = Math.ceil(effectTail(player.effects) * sampleRate);
      const complete = (child?.length ?? frames) + extra;
      reserve(complete * 2); // Processed stereo, including the full nested tail.
      const neutralMix = !!child && !clip.loop && !clip.reverse && clip.speed === 1 &&
        clip.sourceStart === 0 && Math.abs(clip.sourceEnd - playerDuration(player)) < 1e-6 &&
        Math.abs(clip.duration - clip.sourceEnd) < 1e-6;
      // One retained waveform and two channel reads. A looped or stretched
      // use can be much longer than its source, even in a short work.
      reserve((neutralMix ? complete : Math.ceil(clip.duration * sampleRate)) * 3);
      return { clip, frames, extra, neutralMix, child, water };
    });
    return { project: mix, length, layers };
  };
  return { plan: visit(project, 0, [], true), solos };
}

/** Check frame allocations. Voice-specific DSP limits still apply at render time. */
export function assertRenderBudget(project: Project, sampleRate = SAMPLE_RATE): void {
  planRender(project, sampleRate);
}

export function renderProject(
  project: Project,
  sampleRate = SAMPLE_RATE,
): RenderResult {
  const { plan, solos } = planRender(project, sampleRate);
  return renderNested(plan, sampleRate, 0, { synthOperations: 0, solos });
}
function renderNested(
  plan: MixPlan,
  sampleRate: number,
  depth: number,
  context: { synthOperations: number; solos: string[][] },
  path: string[] = [],
  absoluteStart = 0,
): RenderResult {
  const { project, length } = plan;
  const reserveSynthOperations = (operations: number) => {
    context.synthOperations += operations;
    if (context.synthOperations > 60_000_000) throw Error("error.renderBudget");
  };
  const left = new Float32Array(length),
    right = new Float32Array(length),
    inputs: Record<string, Float32Array> = Object.create(null),
    tails: Record<string, number> = Object.create(null),
    processedLayers: Record<string, Float32Array> = Object.create(null);
  let tailLimited = false;
  let usedLength = Math.round(project.duration * sampleRate);
  for (const step of plan.layers) {
    const { clip, frames: n, extra, neutralMix } = step;
    const layer = {
      ...clip,
      duration: clip.player.duration ?? clip.duration,
    };
    const sourceLeft = new Float32Array(n),
      sourceRight = new Float32Array(n);
    const noise = rng(layer.player.noiseSeed);
    if(layer.player.synth?.program) {
      const p=layer.player.synth.program;
      reserveSynthOperations(n * compileExpression(p.expression,p.parameters.map(x=>x.variable)).cost);
    }
    const expression = expressionVoice(layer.player.synth, layer.player.synthValues, noise, n);
    let phase = 0;
    const filters = [0, 0],
      previousInputs = [0, 0],
      previousOutputs = [0, 0];
    const alpha =
      1 -
      Math.exp(
        (-2 * Math.PI * Math.min(layer.player.cutoff, sampleRate * 0.45)) /
          sampleRate,
      );
    const asset = layer.player.assetId
      ? project.assets[layer.player.assetId]
      : null;
    const child = step.child
      ? renderNested(step.child, sampleRate, depth + 1, context,
          [...path, layer.id], absoluteStart + layer.start)
      : null;
    if (child) {
      Object.assign(inputs, child.inputs); Object.assign(tails, child.tails);
      Object.assign(processedLayers, child.processedLayers); tailLimited ||= !!child.tailLimited;
    }
    // Water uses the same bounded expression layers and stereo mix as its study project.
    const water = step.water
      ? renderNested(step.water, sampleRate, 0, context, [...path, layer.id])
      : null;
    const performance =
      layer.player.type === "instrument" && layer.player.score
        ? renderScore(
            layer.player.score,
            project.assets,
            layer.duration,
            sampleRate,
            layer.player.noiseSeed,
            context,
          )
        : null;
    let physical: Float32Array | undefined;
    if (layer.player.type === "impact") {
      if (!layer.player.impact) throw Error("Invalid impact parameters");
      physical = renderImpact(layer.player.impact, sampleRate, layer.duration, reserveSynthOperations);
    } else if (layer.player.type === "rodSwing") {
      if (!layer.player.rodSwing) throw Error("Invalid rod swing parameters");
      physical = renderRodSwing(layer.player.rodSwing, sampleRate, layer.player.noiseSeed, layer.duration, reserveSynthOperations);
    } else if (isFoleyScene(layer.player.type)) {
      physical = renderFoley(layer.player.type, layer.player.foley, sampleRate, layer.player.noiseSeed, n, reserveSynthOperations);
    }
    const sc = layer.player.type === "synth" && layer.player.synth?.scProgram;
    if (sc) {
      reserveSynthOperations(n * (sc.voice==="authored-v1"?Math.max(12,compileAuthoredSynth(sc.source).graph.units.length):12));
      const release = Math.min(layer.duration/2, Math.max(0.005,layer.player.release));
      mixScNotes([{program:sc,part:layer.id,frequency:layer.player.frequency,strength:0.8,
        gain:1,seed:layer.player.noiseSeed & 65535,start:0,held:Math.max(0.005,layer.duration-release),
        release:sc.voice==="steelTongue"?layer.duration:release,oneShot:sc.voice==="steelTongue",
        effectLength:layer.duration, synthValues:playerSynthValues(layer.player),
        sweepRatio:layer.player.endFrequency/layer.player.frequency}],sampleRate,sourceLeft,sourceRight);
    }
    const channels = child ? [child.left, child.right] : performance
      ? [performance.left, performance.right]
      : asset
        ? samples(asset)
        : null;
    const sourceRate =
      child || performance ? sampleRate : (asset?.sampleRate ?? sampleRate);
    const hasNaturalResponse = layer.player.type === "composition" || layer.player.type === "instrument" || !!physical || !!water;
    const monoSource = !!physical || (layer.player.type === "synth" && !sc);
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate,
        u = t / layer.duration,
        frequency =
          layer.player.frequency *
          Math.pow(layer.player.endFrequency / layer.player.frequency, u);
      phase = (phase + Math.min(frequency, sampleRate * 0.45) / sampleRate) % 1;
      let value = 0,
        stereo = 0;
      if (physical) { value = physical[i] ?? 0; stereo = value; }
      else if (water) { value = water.left[i] ?? 0; stereo = water.right[i] ?? 0; }
      else if(sc) { value=sourceLeft[i]; stereo=sourceRight[i]; }
      else if (layer.player.type !== "synth" && channels) {
        // frequency is the playback-rate control for samples; 440 Hz means original pitch.
        const pos = t * sourceRate;
        const read = (channel: Float32Array) => {
          if (pos < 0 || pos >= channel.length) return 0;
          const j = Math.floor(pos),
            f = pos - j;
          return channel[j] * (1 - f) + (channel[j + 1] ?? channel[j]) * f;
        };
        value = read(channels[0]);
        stereo = read(channels[1] ?? channels[0]);
      } else {
        value = expression ? expression(t,phase,frequency,layer.duration) : synthSample("oscillator-v1", layer.player.wave, phase, noise);
        stereo = value;
      }
      const attack =
          layer.player.attack > 0 ? clamp(t / layer.player.attack, 0, 1) : 1,
        release = Math.min(layer.player.release, layer.duration);
      const tail =
        release > 0
          ? clamp((layer.duration - t) / release, 0, 1)
          : hasNaturalResponse ? 1 : clamp(((layer.duration - t) * sampleRate) / 32, 0, 1);
      const envelope =
        attack *
        tail *
        Math.exp(-layer.player.decay * u);
      const process = (input: number, c: number) => {
        const cutoff = curveValue(
          layer.automation?.cutoff,
          u,
          layer.player.cutoff,
          true,
        );
        const coefficient = layer.automation?.cutoff?.length
          ? 1 -
            Math.exp(
              (-2 * Math.PI * Math.min(cutoff, sampleRate * 0.45)) / sampleRate,
            )
          : alpha;
        filters[c] += coefficient * (input - filters[c]);
        const dc = hasNaturalResponse
            ? cutoff >= 22000
              ? input
              : filters[c]
            : filters[c] - previousInputs[c] + 0.995 * previousOutputs[c];
        previousInputs[c] = filters[c];
        previousOutputs[c] = dc;
        return (
          (layer.player.drive
            ? Math.tanh(dc * (1 + layer.player.drive)) /
              Math.tanh(1 + layer.player.drive)
            : dc) *
          envelope *
          layer.player.level
        );
      };
      const vl = process(value, 0),
        vr = monoSource ? vl : process(stereo, 1);
      sourceLeft[i] = vl;
      sourceRight[i] = vr;
    }
    // Effects belong to the child. Render its complete output before the parent reads it.
    const sourceLength = child ? child.left.length : n;
    const completeL = child || extra ? new Float32Array(sourceLength + extra) : sourceLeft;
    const completeR = child || extra ? new Float32Array(sourceLength + extra) : sourceRight;
    if (child) {
      // Fade the mixed child output, retaining its own envelopes and effect tails.
      for (let i = 0; i < sourceLength; i++) {
        const time = i / sampleRate;
        const attack = layer.player.attack > 0 ? clamp(time / layer.player.attack, 0, 1) : 1;
        const release = Math.min(layer.player.release, layer.duration);
        const fade = attack * (release > 0 ? clamp((layer.duration - time) / release, 0, 1) : 1);
        completeL[i] = child.left[i] * layer.player.level * fade;
        completeR[i] = child.right[i] * layer.player.level * fade;
      }
    } else if (extra) { completeL.set(sourceLeft); completeR.set(sourceRight); }
    if (layer.player.effects) processEffects(completeL, completeR, sampleRate, layer.player.effects);
    if (extra && Math.max(Math.abs(completeL.at(-1)!), Math.abs(completeR.at(-1)!)) >= 0.001) {
      tailLimited = true;
      const fadeFrames = Math.min(extra, Math.round(0.01 * sampleRate));
      for (let i = completeL.length - fadeFrames; i < completeL.length; i++) {
        const fade = (completeL.length - 1 - i) / Math.max(1, fadeFrames);
        completeL[i] *= fade; completeR[i] *= fade;
      }
    }
    const outputLength = neutralMix ? completeL.length : Math.round(clip.duration * sampleRate);
    const audio = new Float32Array(outputLength);
    const own = [...path, clip.id];
    const key = JSON.stringify(own);
    // Both timeline views use the same peak channel after processing, including tails.
    processedLayers[key] = inputs[key] = audio;
    tails[key] = Math.max(0, outputLength / sampleRate - clip.duration);
    if (!path.length) {
      inputs[clip.id] = audio;
      tails[clip.id] = tails[key];
    }
    const offset = Math.round((absoluteStart + clip.start) * sampleRate) -
      Math.round(absoluteStart * sampleRate);
    const audible = !clip.muted && (!context.solos.length || context.solos.some(
      s => s.every((id, i) => own[i] === id) || own.every((id, i) => s[i] === id),
    ));
    if (audible) usedLength = Math.max(usedLength, Math.min(length, offset + outputLength));
    const read = (channel: Float32Array, pos: number) => {
      const frame = Math.round(pos);
      if (Math.abs(pos - frame) <= Number.EPSILON * Math.max(1, Math.abs(pos)) * 8) pos = frame;
      if (pos < 0 || pos >= channel.length) return 0;
      const j = Math.floor(pos), f = pos - j;
      return channel[j] * (1 - f) + (channel[j + 1] ?? channel[j]) * f;
    };
    for (let i = 0; i < outputLength; i++) {
      const time = neutralMix ? i / sampleRate : sourceTime(clip, i / sampleRate);
      if (time === null) continue;
      // Reverse reads the last frame inside the half-open range, never the next cycle.
      const pos = time * sampleRate - (clip.reverse ? 1 : 0);
      const u = i / Math.max(1, outputLength);
      const gain = curveValue(clip.automation?.gain, u, clip.gain);
      const panValue = curveValue(clip.automation?.pan, u, clip.pan);
      const stereo = !!water || clip.player.type === 'composition' || clip.player.type === 'instrument';
      const leftPan = stereo ? (panValue <= 0 ? 1 : Math.cos(panValue * Math.PI / 2)) : Math.cos((panValue + 1) * Math.PI / 4);
      const rightPan = stereo ? (panValue >= 0 ? 1 : Math.cos(-panValue * Math.PI / 2)) : Math.sin((panValue + 1) * Math.PI / 4);
      // Keep the original Float32 clip rounding while summing directly into the mix.
      const l = Math.fround(read(completeL, pos) * gain * leftPan);
      const r = Math.fround(read(completeR, pos) * gain * rightPan);
      audio[i] = Math.abs(l) >= Math.abs(r) ? l : r;
      if (audible && offset + i < length) {
        left[offset + i] += l;
        right[offset + i] += r;
      }
    }
  }
  if (project.echo > 0) {
    const delay = Math.round(0.135 * sampleRate);
    for (let i = delay; i < length; i++) {
      left[i] += right[i - delay] * project.echo;
      right[i] += left[i - delay] * project.echo;
    }
  }
  if (project.effects) processEffects(left, right, sampleRate, project.effects);
  const finalLength = Math.min(
    length,
    depth === 0 ? Math.round(project.duration * sampleRate) : Infinity,
    usedLength + Math.ceil(mixTail(project) * sampleRate),
  );
  let sourcePeak = 0;
  for (let i = 0; i < finalLength; i++) {
    left[i] *= project.master;
    right[i] *= project.master;
    sourcePeak = Math.max(sourcePeak, Math.abs(left[i]), Math.abs(right[i]));
  }
  // A single linked gain preserves transients and stereo balance while keeping WAV below full scale.
  const ceiling = project.effects ? 10 ** (project.effects.ceiling / 20) : 0.98;
  const reduction =
    depth === 0 && sourcePeak > ceiling ? ceiling / sourcePeak : 1;
  let sum = 0,
    peak = 0;
  for (let i = 0; i < finalLength; i++) {
    const fade = depth === 0 && i === finalLength - 1 ? 0 : 1;
    left[i] *= reduction * fade;
    right[i] *= reduction * fade;
    sum += left[i] ** 2 + right[i] ** 2;
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  return {
    left: finalLength === length ? left : left.slice(0, finalLength),
    right: finalLength === length ? right : right.slice(0, finalLength),
    sampleRate,
    peak,
    sourcePeak,
    gainReduction: reduction,
    rms: Math.sqrt(sum / Math.max(1, 2 * finalLength)),
    inputs,
    tails,
    processedLayers,
    tailLimited,
  };
}
export function encodeWav(
  result: Pick<RenderResult, "left" | "right" | "sampleRate">,
): ArrayBuffer {
  const { left, right, sampleRate } = result,
    buffer = new ArrayBuffer(44 + left.length * 4),
    view = new DataView(buffer);
  const text = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++)
      view.setUint8(offset + i, s.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, buffer.byteLength - 8, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, left.length * 4, true);
  for (let i = 0; i < left.length; i++)
    for (let c = 0; c < 2; c++) {
      const x = clamp((c ? right : left)[i], -1, 1);
      view.setInt16(
        44 + i * 4 + c * 2,
        Math.round(x * (x < 0 ? 32768 : 32767)),
        true,
      );
    }
  return buffer;
}
