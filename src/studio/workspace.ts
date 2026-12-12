import { isEditorDraftId, type EditorDraft } from "../storage";
import type { Project } from "../model";
import type { ResourceOrigin } from "../resourceOrigin";
import type { ResourceKind } from "../soundResources";
import { moodOptions, type ReferenceProfile } from "./moodScore";
import { feelings } from "./referenceClips";

export type MusicDirection = {
  scene: string;
  moodId: string;
  variation: 0 | 1;
  source?: "ai";
  referenceId?: number;
  feeling?: string;
  secondaryFeeling?: string;
  profile?: ReferenceProfile;
};
export type WorkspaceTool =
  | "new"
  | "works"
  | "music"
  | "emotion-map"
  | "library"
  | "crate";
export type WorkspaceTarget = {
  key?: string;
  project?: Project;
  origin?: ResourceOrigin;
  notes?: boolean;
  direction?: MusicDirection;
  insert?: { project: Project; kind?: ResourceKind };
};

export function parseMusicDirection(raw: unknown): MusicDirection | undefined {
  if (!raw || typeof raw !== "object") return;
  const {
    moodId,
    scene,
    variation,
    referenceId,
    feeling,
    secondaryFeeling,
    profile,
  } = raw as MusicDirection;
  if (
    typeof scene !== "string" ||
    scene.length > 500 ||
    !moodOptions.some((m) => m.id === moodId) ||
    (variation !== 0 && variation !== 1)
  )
    return;
  const hasReference =
    typeof referenceId === "number" &&
    Number.isSafeInteger(referenceId) &&
    referenceId > 0 &&
    referenceId <= 9999 &&
    feelings.some(([key]) => key === feeling);
  const rating = (n: number) => Number.isFinite(n) && n >= 1 && n <= 9;
  const hasProfile =
    hasReference &&
    profile &&
    rating(profile.arousal) &&
    rating(profile.valence);
  return {
    scene,
    moodId,
    variation,
    ...((raw as MusicDirection).source === "ai" ? { source:"ai" as const } : {}),
    ...(hasReference ? { referenceId, feeling } : {}),
    ...(hasReference &&
    secondaryFeeling !== feeling &&
    feelings.some(([key]) => key === secondaryFeeling)
      ? { secondaryFeeling }
      : {}),
    ...(hasProfile
      ? { profile: { arousal: profile.arousal, valence: profile.valence } }
      : {}),
  };
}

// Composition prompts are private working notes, separate from the portable score.
const directionKey = (key: string) => "soundforge.music-direction.v1." + key;
const lastKey = "soundforge.last-editor.v1";
export function readDirection(key: string) {
  try {
    const raw = localStorage.getItem(directionKey(key));
    if (raw && raw.length < 4096) return parseMusicDirection(JSON.parse(raw));
  } catch {
    /* Optional local notes. */
  }
}
export function rememberEditor(key: string, direction?: MusicDirection) {
  if (!isEditorDraftId(key)) return;
  try {
    localStorage.setItem(lastKey, key);
    if (direction)
      localStorage.setItem(directionKey(key), JSON.stringify(direction));
  } catch {
    /* Browser settings do not affect the project. */
  }
}
export function lastEditor() {
  try {
    return localStorage.getItem(lastKey);
  } catch {
    return null;
  }
}

export function toolForHash(hash: string): WorkspaceTool | undefined {
  const view = hash.replace(/^#/, "").split("/")[0];
  return view === "works" ||
    view === "music" ||
    view === "emotion-map" ||
    view === "library"
    ? view
    : view === "home" || view === "new"
      ? "new"
      : undefined;
}

export function workspaceRoute(
  hash: string,
  drafts: EditorDraft[],
  last: string | null,
) {
  const [view, id] = hash.replace(/^#/, "").split("/");
  if (view === "editor" && id) {
    const key =
      isEditorDraftId(id) && drafts.some((d) => d.id === id) ? id : undefined;
    return { key, tool: undefined, missing: !key };
  }
  const draft = drafts.find((d) => d.id === last) ?? drafts[0];
  return { key: draft?.id, tool: toolForHash(hash), missing: false };
}
