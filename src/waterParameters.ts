export type WaterScene = 'waterDrop' | 'waterBubbles';
export type WaterParameters = { radiusMm: number; density: number };
export const waterSeed = 20371;
export function isWaterScene(type: unknown): type is WaterScene {
  return type === 'waterDrop' || type === 'waterBubbles';
}
export function defaultWaterParameters(): WaterParameters {
  return { radiusMm: 2.4, density: 10 };
}
export function normalizeWater(value: unknown): WaterParameters {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 2)
    throw Error('Invalid water parameters');
  const { radiusMm, density } = value as WaterParameters;
  if (!Number.isFinite(radiusMm) || radiusMm < 1 || radiusMm > 6 ||
      !Number.isInteger(density) || density < 2 || density > 18) throw Error('Invalid water parameters');
  return { radiusMm, density };
}
