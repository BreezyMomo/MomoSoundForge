/** Optional catalogue demonstration. Never part of the instrument's playback mapping. */
export type InstrumentAudition = {
  midi: number;
  velocity: number;
  articulation: string;
  slide?: number;
};

export function isInstrumentAudition(value: unknown): value is InstrumentAudition {
  const a = value as InstrumentAudition;
  return !!a && typeof a === 'object' && !Array.isArray(a) &&
    Object.keys(a).every(key => ['midi', 'velocity', 'articulation', 'slide'].includes(key)) &&
    Number.isInteger(a.midi) && a.midi >= 0 && a.midi <= 127 &&
    Number.isInteger(a.velocity) && a.velocity >= 1 && a.velocity <= 127 &&
    typeof a.articulation === 'string' && !!a.articulation.trim() && a.articulation.length <= 60 &&
    (a.slide === undefined || (Number.isFinite(a.slide) && Math.abs(a.slide) <= 1200));
}
