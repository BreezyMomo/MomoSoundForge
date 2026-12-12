import { barSeconds, snapToBar } from "./barSnap";
import { MIN_CLIP_DURATION, snapTime, type ClipEdit, type ClipTiming } from "./timeline";

const edge = (clip: ClipTiming, mode: ClipEdit) =>
  mode === "end" ? clip.start + clip.duration : clip.start;

// If the whole clip fits inside a bar, snapping past the opposite edge
// would shrink it to the minimum duration.
function canSnapEdge(clip: ClipTiming, mode: ClipEdit, target: number) {
  if (mode === "start") return clip.start + clip.duration - target >= MIN_CLIP_DURATION;
  if (mode === "end") return target - clip.start >= MIN_CLIP_DURATION;
  return true;
}

/** Work in displayed ruler seconds (including group offsets). A whole clip
 * follows its leading edge, but either end can still meet a nearby clip. */
export function clipSnapShift(
  clip: ClipTiming, mode: ClipEdit, targets: number[], tolerance: number, bpm?: number,
) {
  const anchor = edge(clip, mode);
  const shift = snapTime(anchor, targets, tolerance) - anchor;
  const end = clip.start + clip.duration;
  const endShift = mode === "move" ? snapTime(end, targets, tolerance) - end : 0;
  const near = endShift !== 0 && (shift === 0 || Math.abs(endShift) < Math.abs(shift)) ? endShift : shift;
  if (!bpm) return near;
  // An exact edge match also counts: don't pull a clip away from the cursor or a marker.
  if (targets.includes(anchor) || (mode === "move" && targets.includes(end))) return 0;
  const bar = snapToBar(anchor, bpm);
  if (!canSnapEdge(clip, mode, bar)) return near;
  return near !== 0 && Math.abs(near) < Math.abs(bar - anchor) ? near : bar - anchor;
}

/** Timeline edits round to microseconds. Step over the current line even
 * when a non-integer bar duration was rounded during the previous edit. */
export function clipBarNudge(clip: ClipTiming, mode: ClipEdit, direction: -1 | 1, bpm: number) {
  const at = edge(clip, mode);
  const nearest = snapToBar(at, bpm);
  const target = (nearest - at) * direction > 1e-6 ? nearest : nearest + direction * barSeconds(bpm);
  return canSnapEdge(clip, mode, target) ? target - at : 0;
}
