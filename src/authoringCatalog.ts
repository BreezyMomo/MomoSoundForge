import { bundledEntries } from "./bundledLibrary";
import { resourceSearch } from "./resourceSearch";
import type { RemoteState } from "./remoteSubscriptions";

export const bundledCatalog = bundledEntries.map(entry => ({
  id: "bundled:" + entry.id,
  name: entry.names.zh,
  names: entry.names,
  kind: entry.kind,
  role: entry.role,
  category: entry.category,
  family: entry.family,
  description: entry.description,
  controls: entry.controls,
  contentId: entry.contentId,
  library: "SuperCollider",
}));

export function factoryCatalog(subscriptions: readonly RemoteState[]) {
  return [
    ...bundledCatalog,
    ...subscriptions.flatMap(s => s.enabled && s.index ? s.index.entries.map(e => ({
      id: 'remote:' + s.id + ':' + e.id, name: e.name, names: e.names, kind: e.kind,
      category: e.category, description: e.description, contentId: e.contentId, library: s.name,
    })) : []),
  ];
}

export function loadBundledResource(id: string) {
  const entry = bundledEntries.find(e => "bundled:" + e.id === id);
  if (!entry) throw Error("resources.missing");
  return entry.load(false);
}

type SearchEntry = {
  id: string; name: string; names?: Record<string, string>; category?: string;
  description?: string; family?: string; library?: string; kind?: string;
  role?: string; controls?: Record<string, string[]>; contentId?: string;
};

export function searchCatalog<T extends SearchEntry>(entries: readonly T[], query: string): T[] {
  const term = query.trim();
  if (!term) return entries.slice();
  const rank = resourceSearch(term);
  const matches = entries.map(entry => {
    const detail = [entry.description, entry.category, entry.family, entry.library, entry.kind,
      entry.role === "effect" ? "音效 Sound effects" : entry.role,
      ...Object.values(entry.controls ?? {}).flat()].join(" ");
    const score = term === entry.id || term === entry.contentId ? 6
      : rank([entry.name, ...Object.values(entry.names ?? {})], detail);
    return { entry, score };
  });
  return matches.filter(m => m.score > 0).sort((a, b) => b.score - a.score).map(m => m.entry);
}
