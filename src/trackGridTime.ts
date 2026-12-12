import type { PlayerInput } from "./model";
import { beatsToSeconds, secondsToBeats } from "./instruments";
import type { TimeRange } from "./playerPlayback";

export type BeatWindow = {
  cycle: number;
  low: number;
  high: number;
  // Timeline seconds at source beat zero, including track and group placement.
  origin: number;
  secondsPerBeat: number;
};

/** Share bar numbers with the arrangement only when both grids actually align. */
export function gridBarNumber(window: BeatWindow, beat: number, bpm?: number) {
  const localBar = Math.floor(beat / 4) + 1;
  if (!bpm || Math.abs(window.secondsPerBeat - 60 / bpm) > 1e-8) return localBar;
  const offset = window.origin / (4 * window.secondsPerBeat);
  const nearest = Math.round(offset);
  return Math.abs(offset - nearest) < 1e-7 && localBar + nearest > 0 ? localBar + nearest : localBar;
}

export function canExtendScore(layer: PlayerInput) {
  return (
    !layer.reverse &&
    !layer.loop &&
    Math.abs(layer.sourceEnd - layer.player.duration) < 0.001 &&
    Math.abs(
      (layer.sourceEnd - layer.sourceStart) / layer.speed - layer.duration,
    ) < 0.001
  );
}

/** Each pass reads the same source notes, including when repeated or reversed. */
export function trackBeatWindows(
  layer: PlayerInput,
  offset: number,
  from: number,
  to: number,
  secondsPerPixel: number,
): BeatWindow[] {
  const bpm = layer.player.score!.bpm;
  const start = offset + layer.start;
  const low = secondsToBeats(layer.sourceStart, bpm);
  const high = secondsToBeats(layer.sourceEnd, bpm);
  const cycleSeconds = (layer.sourceEnd - layer.sourceStart) / layer.speed;
  const forward = beatsToSeconds(1, bpm) / layer.speed;
  from = Math.max(start, from);
  if (!canExtendScore(layer)) to = Math.min(to, start + layer.duration);
  if (to <= from || cycleSeconds <= 0) return [];
  const first = layer.loop
    ? Math.max(0, Math.floor((from - start) / cycleSeconds))
    : 0;
  const last = layer.loop ? Math.ceil((to - start) / cycleSeconds) - 1 : 0;
  // Repetitions narrower than one screen pixel share a representative pass.
  const stride = Math.max(1, Math.ceil(secondsPerPixel / cycleSeconds));
  const windows: BeatWindow[] = [];
  for (let cycle = first; cycle <= last; cycle += stride) {
    const base = start + cycle * cycleSeconds;
    const origin = layer.reverse ? base + high * forward : base - low * forward;
    const secondsPerBeat = layer.reverse ? -forward : forward;
    const a = (from - origin) / secondsPerBeat,
      b = (to - origin) / secondsPerBeat;
    const visibleLow = Math.max(low, Math.min(a, b));
    const visibleHigh = canExtendScore(layer)
      ? Math.max(a, b)
      : Math.min(high, Math.max(a, b));
    if (visibleHigh > visibleLow)
      windows.push({
        cycle,
        origin,
        secondsPerBeat,
        low: visibleLow,
        high: visibleHigh,
      });
  }
  return windows;
}

export function placedSpan(window: BeatWindow, beat: number, length: number) {
  const a = Math.max(beat, window.low),
    b = Math.min(beat + length, window.high);
  if (b <= a) return null;
  const t1 = window.origin + a * window.secondsPerBeat,
    t2 = window.origin + b * window.secondsPerBeat;
  return { left: Math.min(t1, t2), width: Math.abs(t2 - t1) };
}

/** Match the visible leading edge of a note in a neighbouring instrument part. */
export function nearestTrackOnset(
  tracks: { layer: PlayerInput; offset: number; audible?: TimeRange }[],
  time: number,
  tolerance: number,
  duration: number,
) {
  let closest: number | undefined;
  let distance = tolerance;
  for (const { layer, offset, audible } of tracks) {
    const score = layer.player.score;
    if (!score?.notes.length) continue;
    const placed = offset + layer.start;
    const start = Math.max(placed, audible?.start ?? 0);
    const end = Math.min(duration, placed + layer.duration, audible?.end ?? duration);
    const windows = trackBeatWindows(
      layer,
      offset,
      Math.max(start, time - tolerance),
      Math.min(end, time + tolerance),
      tolerance / 8,
    );
    for (const w of windows)
      for (const note of score.notes) {
        const beat = layer.reverse ? note.start + note.duration : note.start;
        if (beat < w.low - 1e-8 || beat > w.high + 1e-8) continue;
        const onset = w.origin + beat * w.secondsPerBeat;
        const delta = Math.abs(time - onset);
        if (onset >= start - 1e-8 && onset < end && delta <= distance) {
          closest = onset;
          distance = delta;
        }
      }
  }
  return closest;
}
