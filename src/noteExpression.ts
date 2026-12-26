/** Per-note performance. It follows the note when it is copied, stretched or transposed. */
export type NoteExpression = {
  touch?: "staccato" | "legato";
  slide?: number;
  bend?: number;
  vibrato?: number;
  tremolo?: number;
  rate?: number;
  swell?: number;
  curve?: [phase: number, gain: number][];
};

const ranges = {
  slide: [-1200, 1200], bend: [-1200, 1200], vibrato: [0, 100],
  tremolo: [0, 1], rate: [2, 12], swell: [-1, 1],
} as const;

export const NOTE_EXPRESSION_SCHEMA = {
  touch: "Optional legato (gentle attack and a short overlap) or staccato (short gate and damped tail).",
  slide: "Starting pitch offset in cents. Glides to pitch over the attack.",
  bend: "Final pitch offset in cents. Bends over the second half of the note.",
  vibrato: "Pitch modulation depth in cents.",
  tremolo: "Amplitude modulation depth.",
  rate: "Modulation rate in Hz. Default 5.5.",
  swell: "Positive for crescendo, negative for diminuendo. Zero is steady.",
  ranges,
  curve: "Optional 2–8 [phase, gain] pairs. Phases strictly increase from 0 to 1. Gain 0–1.5 multiplies dynamics.",
  appliesTo: "All fields optional. Pitched, gated voices only. One-shots and fixed-pitch pads retain their authored performance.",
};

const within = (value: unknown, lo: number, hi: number) =>
  typeof value === "number" && Number.isFinite(value) && value >= lo && value <= hi;

export function isNoteExpression(value: unknown): value is NoteExpression {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
    ![null, Object.prototype].includes(Object.getPrototypeOf(value))) return false;
  for (const [key, field] of Object.entries(value)) {
    if (key === "touch") {
      if (field !== "legato" && field !== "staccato") return false;
    } else if (key === "curve") {
      if (!Array.isArray(field) || field.length < 2 || field.length > 8) return false;
      let last = -1;
      for (const point of field) {
        if (!Array.isArray(point) || point.length !== 2 ||
          !within(point[0], 0, 1) || point[0] <= last || !within(point[1], 0, 1.5)) return false;
        last = point[0];
      }
      if (field[0][0] !== 0 || last !== 1 || !field.some(point => point[1] > 0)) return false;
    } else {
      if (!Object.hasOwn(ranges, key)) return false;
      const [lo, hi] = ranges[key as keyof typeof ranges];
      if (!within(field, lo, hi)) return false;
    }
  }
  return true;
}

/** Stable field order for take comparison. Zero-depth controls don't create a new take. */
export function activeExpression(value: NoteExpression | undefined): NoteExpression | undefined {
  if (!value) return;
  const { touch, slide, bend, vibrato, tremolo, rate, swell, curve } = value;
  const active = {
    ...(touch && { touch }), ...(slide && { slide }), ...(bend && { bend }),
    ...(vibrato && { vibrato }), ...(tremolo && { tremolo }),
    ...((vibrato || tremolo) && rate && rate !== 5.5 && { rate }),
    ...(swell && { swell }), ...(curve?.some(point => point[1] !== 1) && { curve }),
  };
  return Object.keys(active).length ? active : undefined;
}

/**
 * Integrate pitch ratios, not offsets. A continuously advancing source cursor
 * preserves phase through a slide and lets the sampler, tail checks and offline
 * renderer agree on the exact note-off time. Times are in seconds.
 */
export function expressionPlan(e: NoteExpression, duration: number) {
  const short = e.touch === "staccato", connected = e.touch === "legato";
  const held = short ? duration * 0.45 : connected ? duration + Math.min(0.06, duration * 0.15) : duration;
  const glide = Math.min(held * 0.35, 0.15);
  const slide = 2 ** ((e.slide ?? 0) / 1200) - 1;
  const bend = 2 ** ((e.bend ?? 0) / 1200) - 1;
  const vibrato = 2 ** ((e.vibrato ?? 0) / 1200) - 1;
  const omega = 2 * Math.PI * (e.rate ?? 5.5);
  const vibratoStart = Math.min(held * 0.2, 0.09);
  const swell = e.swell ?? 0;
  const damp = Math.min(0.06, duration * 0.35);
  const sourceAt = (seconds: number) => {
    if (!slide && !bend && !vibrato) return seconds;
    const t = Math.min(held, seconds);
    const head = Math.min(t, glide), tail = Math.max(0, t - held / 2);
    return seconds + slide * head * (1 - head / (2 * glide))
      + bend * (tail * tail / held + seconds - t)
      + (vibrato ? vibrato * (1 - Math.cos(omega * Math.max(0, t - vibratoStart))) / omega : 0);
  };
  const sourceHeld = sourceAt(held);
  const outputAt = (source: number) => {
    if (!slide && !bend && !vibrato) return source;
    if (source >= sourceHeld) return held + (source - sourceHeld) / (1 + bend);
    // The minimum rate is >0.43 even with a downward octave and max vibrato.
    let lo = 0, hi = Math.min(held, source * 3);
    for (let i = 0; i < 36; i++) {
      const mid = (lo + hi) / 2;
      if (sourceAt(mid) > source) hi = mid;
      else lo = mid;
    }
    return (lo + hi) / 2;
  };
  const gainAt = (seconds: number) => {
    const phase = Math.min(seconds / held, 1);
    let gain = 1 - (swell > 0 ? swell * (1 - phase) : -swell * phase);
    if (connected) gain *= Math.min(1, seconds / Math.min(0.025, held * 0.2));
    if (short) gain *= Math.max(0, Math.min(1, (held + damp - seconds) / damp));
    if (e.tremolo) gain *= 1 - e.tremolo * (0.5 - 0.5 * Math.cos(omega * seconds));
    if (e.curve) {
      let i = 1;
      while (i < e.curve.length - 1 && e.curve[i][0] < phase) i++;
      const [x, a] = e.curve[i - 1], [y, b] = e.curve[i];
      gain *= a + (b - a) * ((phase - x) / (y - x));
    }
    return gain;
  };
  return { held, sourceHeld, sourceAt, outputAt, gainAt, limit: short ? held + damp : Infinity };
}
