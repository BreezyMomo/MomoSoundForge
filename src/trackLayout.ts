import { beatsToSeconds } from "./instruments";
import { stableHash, type PlayerInput } from "./model";

export type TrackHeight = "compact" | "normal" | "detailed";

// Use spaced hues first. Resolve collisions in ID order so reordering or renaming
// tracks cannot reshuffle their colours, even when several use the same instrument.
const hues = [169, 42, 262, 200, 331, 97, 20, 230, 143, 51, 285, 187, 352, 78, 307, 211];
export function trackHues(inputs: Pick<PlayerInput, "id">[]) {
  const result = new Map<string, number>();
  const used = new Set<number>();
  for (const id of inputs.map(layer => layer.id).sort()) {
    let index = stableHash(id) % hues.length;
    while (used.size < hues.length && used.has(index)) index = (index + 1) % hues.length;
    used.add(index);
    result.set(id, hues[index]);
  }
  return result;
}

// Only shorten unique names with an explicit subtitle. Keep similarly named parts
// distinguishable, and never alter the stored name or its accessible label.
export function trackTitle(layer: PlayerInput, siblings: PlayerInput[]) {
  const title = layer.name.split(" · ")[0].trim();
  return title && title !== layer.name &&
    !siblings.some(other => other !== layer && other.name.split(" · ")[0].trim() === title)
    ? title : layer.name;
}

export type BarTick = { time: number; bar?: number };

/** The phrase grid counts four beats per bar. The right edge is a duration,
 * not an additional bar, even when a loop ends exactly on a bar line. */
export function barRulerTicks(duration: number, width: number, bpm: number): BarTick[] {
  const seconds = beatsToSeconds(4, bpm);
  const bars = duration / seconds;
  const slots = Math.max(1, Math.min(512, Math.floor(width / 78)));
  const interval = 2 ** Math.max(0, Math.ceil(Math.log2(bars / slots)));
  const ticks: BarTick[] = [{ time: 0, bar: 1 }];
  if (Number.isFinite(bars) && bars > 0 && Number.isFinite(interval)) {
    for (let bar = interval; bar < bars; bar += interval) {
      if ((bars - bar) / bars * width < 70) break;
      ticks.push({ time: bar * seconds, bar: bar + 1 });
    }
  }
  ticks.push({ time: duration });
  return ticks;
}
