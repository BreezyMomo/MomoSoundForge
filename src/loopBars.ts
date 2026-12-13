import type { LoopRegion } from "./advanced";
import { barSeconds, snapToBar } from "./barSnap";
import { clamp } from "./model";
import { adjustLoopBoundary } from "./playback";

const epsilon = 1e-9;

type LoopPlan =
  | { kind: "invalid" }
  | { kind: "outside"; available: number }
  | { kind: "fit" | "reduceOverlap"; region: LoopRegion };

/** Bar numbers start at 1. The overlap must fit *after* the requested audible cycle. */
export function planLoopBars(first: number, count: number, bpm: number, duration: number, overlap: number): LoopPlan {
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(count) || first < 1 || count < 1)
    return { kind: "invalid" };
  const step = barSeconds(bpm);
  const start = (first - 1) * step;
  const cycleEnd = (first - 1 + count) * step;
  if (cycleEnd > duration + epsilon)
    return { kind: "outside", available: Math.max(0, Math.floor((duration - start + epsilon) / step)) };

  // A crossfade can cover at most half of the selection, i.e. one audible cycle.
  const room = duration - cycleEnd;
  const allowed = room < epsilon ? 0 : Math.min(count * step, room);
  const reduced = overlap > allowed + epsilon;
  const end = Math.min(duration, cycleEnd + (reduced ? allowed : overlap));
  const crossfade = Math.min(reduced ? allowed : overlap, (end - start) / 2);
  return { kind: reduced ? "reduceOverlap" : "fit", region: { start, end, crossfade } };
}

export type LoopBounds = Pick<LoopRegion, "start" | "end"> & Partial<Pick<LoopRegion, "crossfade">>;

/** Move the entire selection by one bar without changing its length or overlap. */
export function shiftLoopBar(region: LoopRegion, duration: number, bpm: number, direction: -1 | 1) {
  const offset = direction * barSeconds(bpm);
  const start = region.start + offset, end = region.end + offset;
  if (start < -epsilon || end > duration + epsilon) return undefined;
  return { ...region, start: Math.max(0, start), end: Math.min(duration, end) };
}

/** The right handle includes the overlap. Snap the audible end without changing that overlap. */
export function moveLoopEdge(
  region: LoopBounds,
  edge: "start" | "end",
  time: number,
  duration: number,
  bpm?: number,
  direction?: -1 | 1,
): LoopBounds {
  if (!bpm) return adjustLoopBoundary(region, edge, time, duration);
  const step = barSeconds(bpm);
  const overlap = region.crossfade ?? 0;
  const offset = edge === "end" ? overlap : 0;
  const minLength = Math.max(0.01, 2 * overlap);
  const min = edge === "start" ? 0 : region.start + minLength;
  const max = edge === "start" ? region.end - minLength : duration;
  const first = Math.ceil((min - offset - epsilon) / step);
  const last = Math.floor((max - offset + epsilon) / step);
  if (last < first) return region;
  const current = (region[edge] - offset) / step;
  const snapped = direction === 1 ? (Math.floor(current + epsilon) + 1) * step
    : direction === -1 ? (Math.ceil(current - epsilon) - 1) * step
    : snapToBar(time - offset, bpm);
  const value = clamp(clamp(snapped, first * step, last * step) + offset, min, max);
  if (direction && direction * (value - region[edge]) <= epsilon) return region;
  return { ...region, [edge]: value };
}
