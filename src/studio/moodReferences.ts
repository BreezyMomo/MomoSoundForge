import { moodFor, moodOptions } from "./moodScore";
import { feelings, sceneFeelings, topFeelings, type ReferenceClip } from "./referenceClips";

function labelFor(moodId: string, wanted: string[]) {
  if (!moodId) return wanted[0];
  if (!moodOptions.some(({ id }) => id === moodId)) return undefined;
  // A single writing direction can cover several distinct listener labels.
  const exact = wanted.find((label) => moodFor("", label) === moodId);
  const key = moodId === "dream" ? "dreamy" : moodId;
  return exact ?? feelings.find(([, id]) => id === key)?.[0];
}

export function targetLabel(moodId: string, scene: string): string | undefined {
  return labelFor(moodId, sceneFeelings(scene).wanted);
}

export function referencePicks(
  tracks: ReferenceClip[], moodId: string, scene: string, page: number,
): ReferenceClip[] {
  const { wanted, excluded } = sceneFeelings(scene);
  const label = labelFor(moodId, wanted);
  if (!label || !tracks.length) return [];
  const secondary = wanted.filter((key) => key !== label);
  excluded.delete(label); // The user explicitly picked this mood.
  const avoid = [...excluded];
  const seen = new Set<string | number>();
  const ranked = tracks.map((track) => {
    const strongest = (keys: string[]) => Math.max(0, ...keys.map((key) => track.ratings[key] ?? 0));
    const match = (track.ratings[label] ?? 0) - strongest(avoid);
    // A secondary mood may break a close tie, but can't rescue a poor match.
    const score = match > 0 ? match + Math.min(match, strongest(secondary)) * 0.2 : 0;
    return { track, score };
  }).filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.track.id - b.track.id)
    .filter(({ track }) => {
      const source = track.source || track.id;
      if (seen.has(source)) return false;
      seen.add(source);
      return true;
    });
  if (!ranked.length) return [];

  // Keep each group's best match. Among near ties, prefer a different
  // secondary impression or at least one step of arousal on the 1–9 scale.
  const count = ranked.length;
  const start = Number.isSafeInteger(page) && page > 0 ? ((page % count) * 3) % count : 0;
  const accent = (track: ReferenceClip) => topFeelings(track).find(([key, n]) => key !== label && n > 0)?.[0];
  // Reproduce earlier groups before taking this page so a promoted clip
  // doesn't show up again in its former position on the next page.
  for (let i = 0; i < Math.min(count, start + 3); i++) {
    if (i % 3 === 0) continue;
    const previous = ranked.slice(i - i % 3, i);
    const offset = ranked.slice(i, i + 6).findIndex(({ track, score }) =>
      score >= ranked[i].score - 4 && previous.every(({ track: other }) => {
        const a = track.affect[0], b = other.affect[0];
        return accent(track) !== accent(other) || (a != null && b != null && Math.abs(a - b) >= 1);
      }),
    );
    if (offset > 0) {
      const [choice] = ranked.splice(i + offset, 1);
      ranked.splice(i, 0, choice);
    }
  }
  return Array.from({ length: Math.min(count, 3) }, (_, i) => ranked[(start + i) % count].track);
}
