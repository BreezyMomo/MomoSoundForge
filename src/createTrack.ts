import { emptyScore } from './instruments';
import { makeComposition, makeImpactLayer, makeLayer, makeProject, assertProjectLimits, updateProjectAtPath, type Project } from './model';
import { normalizeGroups } from './nodeTree';

type TrackKind = 'notes' | 'group' | 'impact';

function newTrack(kind: TrackKind, name: string) {
  if (kind === 'impact') return makeImpactLayer(name);
  if (kind === 'group') return makeComposition({ ...makeProject(name), duration: 2, master: 1 });
  return makeLayer({ name, type: 'instrument', score: emptyScore(), duration: 2, gain: 1, attack: 0, release: 0, decay: 0, cutoff: 22000 });
}

export function createTrack(root: Project, path: string[], kind: TrackKind, name: string) {
  const layer = newTrack(kind, name);
  const next = normalizeGroups(updateProjectAtPath(root, path, p => ({ ...p, inputs: [...p.inputs, layer], duration: Math.max(p.duration, layer.duration) })));
  assertProjectLimits(next);
  return { root: next, id: layer.id };
}
