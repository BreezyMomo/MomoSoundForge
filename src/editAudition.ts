import { resolveControls } from "./advanced";
import { audioResult } from "./exportAudio";
import { secondsToBeats } from "./instruments";
import { clamp, type PlayerInput, type Project, type RenderResult } from "./model";
import { nodeParent, type NodeAddress } from "./nodeTree";
import { timeAtPath, timeFromPath, type TimeRange } from "./playerPlayback";
import { projectTempo } from "./projectTempo";
import { placedSpan, trackBeatWindows } from "./trackGridTime";

export type AuditionWindow = {
  /** Seconds in the buffer to play, which can be the work or a single isolated track. */
  audio: TimeRange;
  /** Seconds on the work ruler. An audition never moves the user's edit cursor. */
  timeline: TimeRange;
};

// Search the current pass and its neighbours only. A short repeated sample can
// have thousands of passes, but the same attacks recur in every full pass.
function focusTime(layer: PlayerInput, cue: number) {
  const end = layer.start + layer.duration;
  const target = cue >= layer.start && cue < end ? cue : layer.start;
  if (!layer.player.score?.notes.length) return target;
  const period = (layer.sourceEnd - layer.sourceStart) / layer.speed;
  if (!(period > 0)) return target;
  const pass = layer.loop ? Math.floor((target - layer.start) / period) : 0;
  const from = layer.start + Math.max(0, pass - 1) * period;
  const to = Math.min(end, layer.start + (pass + 2) * period);
  let best = layer.start, distance = Infinity;
  const lastBeat = secondsToBeats(layer.player.duration, layer.player.score.bpm);
  for (const pass of trackBeatWindows(layer, 0, from, to, 0)) {
    const window = { ...pass, high: Math.min(pass.high, lastBeat) };
    for (const note of layer.player.score.notes) {
      const span = placedSpan(window, note.start, note.duration);
      if (!span) continue;
      const delta = Math.abs(span.left - target);
      if (delta < distance) {
        best = span.left;
        distance = delta;
      }
    }
  }
  return best;
}

function around(focus: number, duration: number, length: number): TimeRange {
  // A little context before an attack helps with both timing and balance.
  const start = clamp(focus - 0.18, 0, Math.max(0, duration - Math.min(1, length)));
  return { start, end: Math.min(duration, start + length) };
}

export function editAuditionWindow(root: Project, cue: number, address?: NodeAddress, isolated = false): AuditionWindow {
  const tempo = projectTempo(root);
  const length = tempo ? clamp(480 / tempo, 2, 6) : 4;
  const layer = address && resolveControls(nodeParent(root, address.path)).inputs.find(l => l.id === address.id);
  let focus = cue < root.duration ? cue : 0;
  if (layer && address) {
    const local = focusTime(layer, timeAtPath(root, address.path, cue) ?? layer.start);
    const global = (seconds: number) => clamp(timeFromPath(root, address.path, seconds, cue), 0, root.duration);
    if (isolated) {
      const audio = layer.duration <= length ? { start: 0, end: layer.duration }
        : around(local - layer.start, layer.duration, length);
      return { audio, timeline: { start: global(layer.start + audio.start), end: global(layer.start + audio.end) } };
    }
    focus = global(local);
  }
  const audio = root.duration <= length ? { start: 0, end: root.duration } : around(focus, root.duration, length);
  return { audio, timeline: audio };
}

/** Keep all processing and deterministic sample choices from the original render.
 * Only de-click the cut edges of the disposable preview. */
export function auditionExcerpt(result: RenderResult, range: TimeRange) {
  const frames = result.left.length;
  const start = clamp(Math.round(range.start * result.sampleRate), 0, frames);
  const end = clamp(Math.round(range.end * result.sampleRate), 0, frames);
  if (start === 0 && end === frames) return result;
  if (end <= start) throw Error("error.project");
  const fade = Math.min(Math.round(0.003 * result.sampleRate), Math.floor((end - start) / 2));
  const cut = (input: Float32Array) => {
    const output = input.slice(start, end);
    for (let i = 0; i < fade; i++) {
      if (start) output[i] *= i / fade;
      if (end < frames) output[output.length - 1 - i] *= i / fade;
    }
    return output;
  };
  return audioResult(cut(result.left), cut(result.right), result.sampleRate);
}

/** Mirror the mixer's solo rule. A soloed ancestor includes its entire subtree. */
export function trackInMix(root: Project, address: NodeAddress) {
  const hasSolo = (p: Project): boolean =>
    p.inputs.some(l => !l.muted && (l.solo || (!!l.player.mix && hasSolo(l.player.mix))));
  let current = root;
  let included = !hasSolo(root);
  const path = [...address.path, address.id];
  for (const [depth, id] of path.entries()) {
    const layer = current.inputs.find(l => l.id === id);
    if (!layer || layer.muted) return false;
    if (layer.solo) included = true;
    if (depth === address.path.length) return included || (!!layer.player.mix && hasSolo(layer.player.mix));
    if (!layer.player.mix) return false;
    current = layer.player.mix;
  }
  return false;
}

/** Keep the original timing, automation and group effects while auditioning
 * just this instrument. All mixer changes are local to the preview. */
export function listenToTrack(root: Project, address: NodeAddress) {
  const path = [...address.path, address.id];
  const isolate = (p: Project, depth: number): Project => ({
    ...p,
    inputs: p.inputs.map(layer => {
      if (layer.id !== path[depth]) return { ...layer, muted: true };
      const mix = layer.player.mix;
      return {
        ...layer, muted: false, solo: false,
        ...(mix && depth < path.length - 1 && { player: { ...layer.player, mix: isolate(mix, depth + 1) } }),
      };
    }),
  });
  return isolate(root, 0);
}
