import { emptyScore } from './instruments';
import { makeComposition, makeImpactLayer, makeRodSwingLayer, makeLayer, makeProject, assertProjectLimits, updateProjectAtPath, type Project } from './model';
import { normalizeGroups } from './nodeTree';
import { FOLEY_SCENES, isFoleyScene, type FoleyScene } from './foleyParameters';
import { isWaterScene, type WaterScene } from './waterParameters';

type NativeEffectType = 'impact' | 'rodSwing' | WaterScene | FoleyScene;
export const nativeEffectTypes = ['impact', 'rodSwing', 'waterDrop', 'waterBubbles', ...FOLEY_SCENES] as const;
type TrackKind = 'notes' | 'group' | NativeEffectType;

export function isNativeEffect(type: unknown): type is NativeEffectType {
  return type === 'impact' || type === 'rodSwing' || isWaterScene(type) || isFoleyScene(type);
}

function newTrack(kind: TrackKind, name: string) {
  if (isWaterScene(kind) || isFoleyScene(kind)) return makeLayer({name, type: kind});
  if (kind === 'impact') return makeImpactLayer(name);
  if (kind === 'rodSwing') return makeRodSwingLayer(name);
  if (kind === 'group') return makeComposition({ ...makeProject(name), duration: 2, master: 1 });
  return makeLayer({ name, type: 'instrument', score: emptyScore(), duration: 2, gain: 1, attack: 0, release: 0, decay: 0, cutoff: 22000 });
}

export function createTrack(root: Project, path: string[], kind: TrackKind, name: string) {
  const layer = newTrack(kind, name);
  const next = normalizeGroups(updateProjectAtPath(root, path, p => ({ ...p, inputs: [...p.inputs, layer], duration: Math.max(p.duration, layer.duration) })));
  assertProjectLimits(next);
  return { root: next, id: layer.id };
}
