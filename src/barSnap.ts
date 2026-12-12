import { beatsToSeconds } from "./instruments";

export const barSeconds = (bpm: number) => beatsToSeconds(4, bpm);

/** Snap to the timeline's bar grid before applying any clip-specific limits. */
export function snapToBar(seconds: number, bpm: number): number {
  const step = barSeconds(bpm);
  return Math.round(seconds / step) * step;
}
