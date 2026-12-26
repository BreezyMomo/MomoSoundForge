import { audioResult } from "./exportAudio";
import { rng, type RenderResult } from "./model";
import { matchGain } from "./audioAnalysis";

export const sceneModes = ["once", "walk", "run", "pickup", "combo", "fire", "custom", "transition"] as const;
export type SceneMode = (typeof sceneModes)[number];
export const sceneLimit = 12;
export type SceneSettings = {
  mode: SceneMode;
  seed: number;
  rate: number;
  repeats: number;
  backgroundGain: number;
  repeatBackground: boolean;
  crossfade: number;
  matchLevels: boolean;
};

export const sceneDefaults: SceneSettings = {
  mode: "walk", seed: 0, rate: 5, repeats: 8, backgroundGain: 0.5,
  repeatBackground: false, crossfade: 1, matchLevels: false,
};

// One pass through every chosen variation before any repeats. At the boundary,
// swap the first two if a new shuffle would repeat the last audible clip.
function shuffledOrder(size: number, count: number, seed: number) {
  const random = rng(seed), order: number[] = [];
  while (order.length < count) {
    const bag = Array.from({ length: size }, (_, i) => i);
    for (let i = size - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    if (size > 1 && bag[0] === order.at(-1)) [bag[0], bag[1]] = [bag[1], bag[0]];
    order.push(...bag);
  }
  return order.slice(0, count);
}

function times(settings: SceneSettings) {
  const steps = (count: number, interval: number) => Array.from({ length: count }, (_, i) => i * interval);
  switch (settings.mode) {
    case "walk": return steps(8, 0.48);
    case "run": return steps(12, 0.29);
    case "pickup": return [0, 0.23, 0.42, 0.56, 0.68, 0.79, 0.89, 0.98];
    case "combo": return [0, 0.17, 0.42, 1.12, 1.29, 1.54];
    case "fire": return steps(16, 0.09);
    case "custom": return steps(settings.repeats, 1 / settings.rate);
    default: return [0];
  }
}

export function levelMatchedClip(reference: RenderResult, clip: RenderResult) {
  const gain = reference === clip ? 1 : matchGain(reference, clip);
  if (gain === 1) return clip;
  return audioResult(clip.left.map(x => x * gain), clip.right.map(x => x * gain), clip.sampleRate);
}

// A short effect can be placed in a ten-second empty timeline. Skip digital
// silence after repeated hits so the last one does not leave a long dead wait.
function hitLength(clip: RenderResult) {
  const length = clip.left.length;
  if (length > sceneLimit * clip.sampleRate) return length;
  let i = length;
  while (i > 0 && clip.left[i - 1] === 0 && clip.right[i - 1] === 0) i--;
  return Math.min(length, i + Math.ceil(clip.sampleRate * 0.05));
}

/** Immutable playback copies. The source samples and game export never receive
 * the preview's volume compensation, stacking or fade envelopes. */
export function previewScene(clips: readonly RenderResult[], settings: SceneSettings, bed?: RenderResult) {
  const { mode, crossfade, backgroundGain, seed, rate, repeats } = settings;
  const sr = clips[0]?.sampleRate;
  const transition = mode === "transition";
  if (!sceneModes.includes(mode) || !Number.isInteger(sr) || sr < 1 || sr > 48000 ||
      !clips.length || clips.length > 5 || (transition && !bed) ||
      !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff ||
      ![rate, backgroundGain, crossfade].every(Number.isFinite) ||
      !(rate >= 1 && rate <= 20) || !Number.isInteger(repeats) || repeats < 1 || repeats > 12 ||
      !(backgroundGain >= 0 && backgroundGain <= 1) || !(crossfade >= 0 && crossfade <= 3) ||
      [...clips, ...(bed ? [bed] : [])].some(c =>
        c.sampleRate !== sr || !c.left.length || c.left.length !== c.right.length)) throw Error("scene.invalid");
  const at = times(settings).map(t => Math.round(t * sr));
  const order = at.length === 1 ? [0] : shuffledOrder(clips.length, at.length, seed);
  const lengths = clips.map(c => at.length > 1 ? hitLength(c) : c.left.length);
  const gains = clips.map(c => settings.matchLevels && c !== clips[0] ? matchGain(clips[0], c) : 1);
  const first = clips[0].left.length, second = bed?.left.length ?? 0;
  const overlap = transition ? Math.min(Math.round(crossfade * sr), Math.floor(first / 2), Math.floor(second / 2)) : 0;
  const switchAt = transition ? Math.min(3 * sr, first - overlap) : 0;
  const natural = transition ? switchAt + Math.min(second, 3 * sr + overlap)
    : Math.max(...at.map((frame, i) => frame + lengths[order[i]]), bed ? Math.min(4 * sr, second) : 0);
  const frames = Math.min(sceneLimit * sr, natural);
  const left = new Float32Array(frames), right = new Float32Array(frames);
  for (const [i, start] of at.entries()) {
    const index = order[i], clip = clips[index];
    const length = Math.min(lengths[index], (transition ? switchAt + overlap : frames) - start);
    for (let j = 0; j < length; j++) {
      const gain = gains[index] * (transition && j >= switchAt ? 1 - (j - switchAt + 1) / overlap : 1);
      left[start + j] += clip.left[j] * gain;
      right[start + j] += clip.right[j] * gain;
    }
  }
  const edge = Math.round(0.005 * sr);
  // Keep identical timing and a common safety gain when switching between
  // triggers only and the game mix. This avoids a false change in loudness.
  const soloChannels = bed && !transition ? [left.slice(), right.slice()] : undefined;
  if (bed) {
    const loop = !transition && settings.repeatBackground && second < frames;
    const taper = Math.min(edge, Math.floor(second / 4));
    const length = loop ? frames : Math.min(second, frames - switchAt);
    for (let i = 0; i < length; i++) {
      const j = i % second;
      let gain = backgroundGain;
      if (loop && taper) gain *= Math.min(1, j / taper, (second - 1 - j) / taper);
      if (transition && i < overlap) gain *= (i + 1) / overlap;
      left[switchAt + i] += bed.left[j] * gain;
      right[switchAt + i] += bed.right[j] * gain;
    }
  }
  // De-click only the edge of the bounded excerpt, never each attack.
  const truncated = natural > frames || second > frames - switchAt ||
    (!transition && bed && settings.repeatBackground && second < frames);
  if (truncated) for (let i = 0; i < Math.min(edge, frames); i++) {
    left[frames - 1 - i] *= i / edge;
    right[frames - 1 - i] *= i / edge;
    if (soloChannels) {
      soloChannels[0][frames - 1 - i] *= i / edge;
      soloChannels[1][frames - 1 - i] *= i / edge;
    }
  }
  const audio = audioResult(left, right, sr);
  const solo = soloChannels && audioResult(soloChannels[0], soloChannels[1], sr);
  const peak = Math.max(audio.peak, solo?.peak ?? 0);
  if (!Number.isFinite(peak)) throw Error("scene.invalid");
  if (peak > 0.98) {
    const gain = 0.98 / peak;
    for (const output of solo ? [audio, solo] : [audio]) {
      for (let i = 0; i < frames; i++) {
        output.left[i] *= gain;
        output.right[i] *= gain;
      }
      output.gainReduction = gain;
      output.peak *= gain;
      output.rms *= gain;
    }
  }
  return { audio, solo, order, at, switchAt, overlap, limited: natural > frames };
}
