import { createTrack, nativeEffectTypes } from "./createTrack";
import type { SoundCategory } from "./libraryPreferences";
import { makeProject } from "./model";
import { resourceFromProject } from "./soundResources";

const categories: Partial<Record<typeof nativeEffectTypes[number], SoundCategory>> = {
  impact: "impacts",
  rodSwing: "motion",
  waterDrop: "liquid",
  waterBubbles: "liquid",
};

// Generate library choices from engine defaults. No recording or catalog download is needed.
export const nativeEffectPresets = nativeEffectTypes.map(type => {
  const id = `native-effect-${type}`;
  const category = categories[type] ?? "foley";
  return {
    id, type, category,
    load(name: string) {
      const { root } = createTrack({ ...makeProject(name), duration: 0.01, master: 1 }, [], type, name);
      return { ...resourceFromProject(root, [], id), category };
    },
  };
});
