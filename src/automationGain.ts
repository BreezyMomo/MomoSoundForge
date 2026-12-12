import { PARAMS, type Automation } from "./advanced";

export function gainCurvePeak(automation: Automation) {
  return Math.max(0, ...(automation.gain ?? []).map(point => point.value));
}

/** Derive the legal adjustment from the loudest point, not from the base gain
 * (which the renderer ignores while gain automation is active). */
export function gainScaleLimit(automation: Automation) {
  const peak = gainCurvePeak(automation);
  return peak > 0 ? Math.min(Number.MAX_SAFE_INTEGER, PARAMS.gain[1] / peak * 100) : 100;
}

/** Scale the entire curve by one factor so dynamics and zero crossings survive.
 * A zero multiplier would destroy the shape. Use track mute for silence. */
export function scaleGainCurve(automation: Automation, percent: number): Automation {
  const points = automation.gain;
  if (!points?.length || !Number.isFinite(percent) || percent <= 0 || percent === 100) return automation;
  const peak = gainCurvePeak(automation);
  if (!(peak > 0)) return automation;
  const target = Math.min(PARAMS.gain[1], peak * percent / 100);
  if (target === peak) return automation;
  const gain = points.map(point => ({
    ...point,
    // Normalize first: the highest point lands exactly on the legal maximum.
    value: point.value / peak * target,
  }));
  if (gain.some((point, i) => point.value === 0 && points[i].value > 0)) return automation;
  return { ...automation, gain };
}
