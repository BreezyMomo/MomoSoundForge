import type { ScVoice } from "./program";
import { mixScEvents, SC_BLOCK, type ScEvent } from "./runtime";
import { osc } from "./osc";

export type ScNote = {
  voice: ScVoice;
  part: string;
  frequency: number;
  strength: number;
  gain: number;
  seed: number;
  start: number;
  held: number;
  release: number;
  oneShot: boolean;
  sweepRatio?: number;
};
const quantize = (seconds: number, rate: number) =>
  Math.round((seconds * rate) / SC_BLOCK) * SC_BLOCK;

// A voice receives a whole performance. Consecutive finger changes on a sustained
// flute can share one breath; independent and overlapping notes keep their own nodes.
export function mixScNotes(
  notes: ScNote[],
  rate: number,
  left: Float32Array,
  right: Float32Array,
) {
  const events: ScEvent[] = [];
  const lastFlute = new Map<
    string,
    { end: number; release: ScEvent; node: number; pitch: number }
  >();
  let nextId = 1000;
  for (const note of notes) {
    const start = quantize(note.start, rate);
    if (start >= left.length) continue;
    const held = note.oneShot
      ? Math.max(0.005, note.release * 0.75)
      : note.held;
    const end = Math.max(start + SC_BLOCK, quantize(note.start + held, rate));
    const drum = note.voice === "steelTongue";
    const amplitude = note.gain * (drum ? 0.92 : 0.62 * note.strength ** 0.8);
    const controls: (string | number)[] = [
      "freq",
      note.frequency,
      "amp",
      amplitude,
    ];
    if (drum)
      controls.push(
        "strength",
        note.strength,
        "touch",
        note.seed / 65536,
        "life",
        note.oneShot ? note.release : note.held + note.release,
        "release",
        note.release,
      );
    else
      controls.push(
        "pressure",
        0.12 + 0.88 * note.strength,
        "release",
        note.oneShot ? Math.max(0.005, note.release - held) : note.release,
      );
    if (note.sweepRatio)
      controls.push("sweepRatio", note.sweepRatio, "sweepTime", note.held);
    let node = nextId++;
    const previous = lastFlute.get(note.part);
    if (
      !drum &&
      !note.oneShot &&
      previous?.end === start &&
      previous.pitch !== note.frequency
    ) {
      node = previous.node;
      // Reuse the queued note-off as the pitch/pressure change at this exact block.
      previous.release.message = osc("/n_set", node, ...controls);
    } else {
      if (!drum) controls.push("seed", note.seed);
      events.push({
        frame: start,
        message: osc("/s_new", note.voice, node, 0, 0, ...controls),
      });
    }
    if (!drum || !note.oneShot) {
      const release = { frame: end, message: osc("/n_set", node, "gate", 0) };
      events.push(release);
      if (!drum && !note.oneShot)
        lastFlute.set(note.part, { end, release, node, pitch: note.frequency });
    }
  }
  mixScEvents(events, rate, left, right);
}
