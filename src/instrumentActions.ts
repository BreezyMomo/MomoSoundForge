import bundle from "@momo/supercollider-library/bundle.json";
import type { Instrument } from "./instruments";

export type ChordAction = "strum" | "sequential-strike" | "arpeggiate" | "sequential-pluck";

function isChordAction(value: unknown): value is ChordAction {
  return value === "strum" || value === "sequential-strike" ||
    value === "arpeggiate" || value === "sequential-pluck";
}

type Profile = {
  entryId: string;
  contentIds: string[];
  instrumentIds: string[];
  voiceIds: string[];
  chordAction: ChordAction;
};
type InstrumentProfiles = {
  schema: "momo.instrument-performance-profiles/v1";
  libraryId: string;
  profiles: Profile[];
};

/** Match older bundled instruments before they carried their own playing actions. */
export function catalogChordActions(
  catalog: { libraryId: string; entries: { id: string; kind: string; contentId: string }[] },
  metadata?: InstrumentProfiles,
): (instrument: Instrument) => ChordAction | undefined {
  const byInstrument = new Map<string, Profile>();
  if (metadata?.schema === "momo.instrument-performance-profiles/v1" && metadata.libraryId === catalog.libraryId &&
      Array.isArray(metadata.profiles) && metadata.profiles.length <= catalog.entries.length) {
    const entries = new Map(catalog.entries.filter(e => e.kind === "instrument").map(e => [e.id, e.contentId]));
    for (const profile of metadata.profiles) {
      if (!profile) continue;
      const content = entries.get(profile.entryId);
      if (!content || !Array.isArray(profile.contentIds) || !profile.contentIds.includes(content) ||
          !Array.isArray(profile.instrumentIds) || !Array.isArray(profile.voiceIds) || !isChordAction(profile.chordAction)) continue;
      for (const id of profile.instrumentIds) byInstrument.set(id, profile);
    }
  }
  return instrument => {
    const profile = byInstrument.get(instrument.id);
    if (!profile) return;
    let matched = false;
    for (const region of instrument.regions) {
      if (!region.synth) continue;
      if (!profile.voiceIds.includes(region.synth.id)) return;
      matched = true;
    }
    if (matched) return profile.chordAction;
  };
}

const fromCatalog = catalogChordActions(bundle.index, (bundle as { performanceProfiles?: InstrumentProfiles }).performanceProfiles);

export function getChordAction(instrument?: Instrument): ChordAction | undefined {
  if (!instrument) return;
  if (!instrument.performance) return fromCatalog(instrument);
  const declared = instrument.performance.settings?.chordAction;
  if (instrument.performance.kind === "pitch" && isChordAction(declared)) return declared;
}
