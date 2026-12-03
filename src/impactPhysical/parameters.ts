export const impactMaterials = ['steel', 'aluminum', 'glass', 'wood', 'brass', 'acrylic', 'granite', 'cement', 'concrete'] as const;
export const impactStrikers = ['wood', 'metal', 'rubber'] as const;
export const impactMountings = ['supported', 'clamped', 'bonded'] as const;
export type ImpactMaterial = typeof impactMaterials[number];
export type ImpactStriker = typeof impactStrikers[number];
export type ImpactMounting = typeof impactMountings[number];

export const impactParameterLimits = {
  lengthMm: [50, 4000],
  widthMm: [50, 4000],
  thicknessMm: [0.3, 250],
  youngGPa: [1, 350],
  density: [300, 20000],
  poisson: [0, 0.49],
  hitX: [0, 1],
  hitY: [0, 1],
  force: [0, 6],
  contactMs: [0.04, 8],
  damping: [0.08, 8],
  room: [0, 1],
  headMassG: [5, 60],
  tipRadiusMm: [3, 20],
  headStiffnessScale: [0.25, 4],
} as const;

export type ImpactParameters = Record<keyof typeof impactParameterLimits, number> & {
  material: ImpactMaterial;
  striker: ImpactStriker;
  mounting: ImpactMounting;
  contactMode: 'auto' | 'fixed';
};

// Subtract the model's support loss at the measurement frequency from Q^-1.
function residualLoss(measuredLoss: number, frequencyHz: number) {
  const omega = 2 * Math.PI * frequencyHz;
  return Math.max(0, measuredLoss - 5 / omega - 3e-8 * omega);
}

type MaterialProfile = Pick<ImpactParameters, 'youngGPa' | 'density' | 'poisson'> & {lossFactor: number};
export const woodProfile = {
  youngGPa: 14.4, density: 482, poisson: 0.372, crossYoungGPa: 1.02, shearGPa: 0.864,
  lossFactor: residualLoss(0.00733, 1022.7), crossLossFactor: residualLoss(0.0182, 269),
};
// 304 steel: NBS IR 79-1609. Directional spruce, glass and aluminum loss:
// Ono (1999), doi:10.1250/ast.20.117. Brass uses the support-loss baseline.
// Giordano (2005), table 8.3 supplies PMMA elasticity; its loss is assumed.
// Granite, cement paste and concrete are illustrative homogeneous specimens.
export const materialProfiles: Record<ImpactMaterial, MaterialProfile> = {
  steel: {youngGPa: 199.6, density: 7880, poisson: 0.290, lossFactor: 0},
  aluminum: {youngGPa: 70.9, density: 2690, poisson: 70.9 / (2 * 27.2) - 1, lossFactor: residualLoss(0.00143, 1087.7)},
  glass: {youngGPa: 72.6, density: 2490, poisson: 72.6 / (2 * 31.0) - 1, lossFactor: residualLoss(0.00196, 968.7)},
  wood: woodProfile,
  brass: {youngGPa: 110, density: 8530, poisson: 0.33, lossFactor: 0},
  acrylic: {youngGPa: 4.695, density: 1190, poisson: 0.353, lossFactor: 0.03},
  granite: {youngGPa: 55, density: 2700, poisson: 0.25, lossFactor: 0.006},
  cement: {youngGPa: 22, density: 1950, poisson: 0.22, lossFactor: 0.015},
  concrete: {youngGPa: 30, density: 2350, poisson: 0.20, lossFactor: 0.015},
};

// Oak compliance from Giordano (2005), table 8.7. Rubber uses the quasi-static
// modulus of a 60 Shore A example from Gent, doi:10.5254/1.3542351.
const oakCompliance = 4 * Math.sqrt(0.01056) / (3 * 0.297e9) - (1 - 0.30 ** 2) / 200e9;
const headProfiles = {
  metal: {contactMs: 0.06, youngGPa: materialProfiles.steel.youngGPa, poisson: 0.29},
  wood: {contactMs: 0.26, youngGPa: (1 - 0.30 ** 2) / oakCompliance / 1e9, poisson: 0.30},
  rubber: {contactMs: 5.50, youngGPa: 0.0981 * (56 + 7.62336 * 60) / (0.137505 * (254 - 2.54 * 60)) / 1000, poisson: 0.49},
};
export const unitImpulseNs = 0.018;

export function setImpactMaterial(p: ImpactParameters, material: ImpactMaterial): ImpactParameters {
  const {youngGPa, density, poisson} = materialProfiles[material];
  return {...p, material, youngGPa, density, poisson};
}

export function setImpactStriker(p: ImpactParameters, striker: ImpactStriker): ImpactParameters {
  return {...p, striker, contactMs: headProfiles[striker].contactMs};
}

export function setImpactPreset(p: ImpactParameters, preset: 'plate' | 'wall'): ImpactParameters {
  if (preset === 'wall') {
    return {...setImpactMaterial(p, 'concrete'), lengthMm: 3000, widthMm: 2400, thicknessMm: 180, mounting: 'bonded'};
  }
  return {...setImpactMaterial(p, 'steel'), lengthMm: 300, widthMm: 200, thicknessMm: 1.5, mounting: 'supported'};
}

export function defaultImpactParameters(): ImpactParameters {
  const {youngGPa, density, poisson} = materialProfiles.steel;
  return {
    material: 'steel', striker: 'metal', mounting: 'supported', contactMode: 'auto',
    lengthMm: 300, widthMm: 200, thicknessMm: 1.5, youngGPa, density, poisson,
    hitX: 0.36, hitY: 0.41, force: 1, contactMs: headProfiles.metal.contactMs, damping: 1, room: 0,
    headMassG: 10, tipRadiusMm: 10, headStiffnessScale: 1,
  };
}

const numericFields = Object.entries(impactParameterLimits);
function member<T extends string>(options: readonly T[], value: unknown): value is T {
  return options.some(option => option === value);
}

export function isImpactParameters(value: unknown): value is ImpactParameters {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const p = value as Record<string, unknown>;
  if (Object.keys(p).length !== numericFields.length + 4 ||
      !['material', 'striker', 'mounting', 'contactMode'].every(key => Object.hasOwn(p, key)) ||
      !member(impactMaterials, p.material) || !member(impactStrikers, p.striker) ||
      !member(impactMountings, p.mounting) || (p.contactMode !== 'auto' && p.contactMode !== 'fixed')) return false;
  return numericFields.every(([key, [min, max]]) => {
    const number = p[key];
    return Object.hasOwn(p, key) && typeof number === 'number' && Number.isFinite(number) && number >= min && number <= max;
  });
}

// Hertz contact between a spherical tip and a half-space. The normal-to-grain
// modulus ratio for Sitka spruce is from USDA Wood Handbook (2010), table 5-1.
export function impactContactMs(p: ImpactParameters): number {
  if (p.contactMode === 'fixed') return p.contactMs;
  const head = headProfiles[p.striker];
  const headModulus = head.youngGPa * p.headStiffnessScale;
  const wood = p.material === 'wood';
  const plateModulus = wood ? p.youngGPa * 0.043 : p.youngGPa;
  const platePoisson = wood ? 0.30 : p.poisson;
  const reducedModulus = 1 / ((1 - head.poisson ** 2) / headModulus + (1 - platePoisson ** 2) / plateModulus);
  const mass = p.headMassG / 1000;
  const stiffness = (4 / 3) * reducedModulus * 1e9 * Math.sqrt(p.tipRadiusMm / 1000);
  const speed = unitImpulseNs * p.force / (2 * mass);
  return speed > 0 ? 1000 * 2.9432751843247047 * (5 * mass / (4 * stiffness)) ** 0.4 * speed ** -0.2 : 0;
}
