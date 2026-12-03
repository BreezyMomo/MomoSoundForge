import calibration from "./foleyCalibration.json";

export const FOLEY_SCENES = ["rulerPluck", "crumpleFoil", "crumpleWrapper", "crushCan"] as const;
export type FoleyScene = typeof FOLEY_SCENES[number];
export type RulerParameters = { overhangMm: number; deflectionMm: number };
export type CrumpleParameters = { speed: number; pressure: number };
export type FoleyParameters = RulerParameters | CrumpleParameters;

export const foleyRate = 32000;
export const foleyLimits = {
  overhangMm: [65, 180], deflectionMm: [1, 8],
  speed: [0.5, 2], pressure: [15, 100],
} as const;
export const foleySeeds = { rulerPluck: 71233, crumpleFoil: 55281, crumpleWrapper: 37821, crushCan: 9191 };
const referenceOverhangMm = 107;
const rulerPeriodFrames = calibration.ruler.strikes.reduce((sum, strike) => sum + strike.frames, 0);

export function isFoleyScene(type: unknown): type is FoleyScene {
  return FOLEY_SCENES.some(scene => scene === type);
}

export function defaultFoleyParameters(type: FoleyScene): FoleyParameters {
  return type === "rulerPluck"
    ? { overhangMm: referenceOverhangMm, deflectionMm: 4 }
    : { speed: 1, pressure: 60 };
}

export function normalizeFoleyParameters(type: "rulerPluck", value: unknown): RulerParameters;
export function normalizeFoleyParameters(type: Exclude<FoleyScene, "rulerPluck">, value: unknown): CrumpleParameters;
export function normalizeFoleyParameters(type: FoleyScene, value: unknown): FoleyParameters;
export function normalizeFoleyParameters(type: FoleyScene, value: unknown): FoleyParameters {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 2)
    throw Error("Invalid foley parameters");
  const input = value as Record<string, unknown>;
  const read = (key: keyof typeof foleyLimits) => {
    const n = input[key], [min, max] = foleyLimits[key];
    if (typeof n !== "number" || !Number.isFinite(n) || n < min || n > max)
      throw Error("Invalid foley parameters");
    return n;
  };
  return type === "rulerPluck"
    ? { overhangMm: read("overhangMm"), deflectionMm: read("deflectionMm") }
    : { speed: read("speed"), pressure: read("pressure") };
}

// For a uniform cantilever, the bending period scales with the square of its free length.
export function rulerPeriodScale(overhangMm: number) {
  return (overhangMm / referenceOverhangMm) ** 2;
}

export function foleyFrames(parameters: FoleyParameters) {
  return "overhangMm" in parameters
    ? Math.max(Math.round(foleyRate * 1.65), Math.ceil(calibration.ruler.start +
        rulerPeriodScale(parameters.overhangMm) * rulerPeriodFrames + foleyRate * 0.12))
    : Math.round(foleyRate * (2.6 / parameters.speed));
}
