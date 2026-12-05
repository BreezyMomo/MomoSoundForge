import { createTrack, nativeEffectTypes } from "./createTrack";
import type { SoundCategory } from "./libraryPreferences";
import { makeProject } from "./model";
import { resourceFromProject } from "./soundResources";
import previews from "./nativeEffectWaveforms.json";

const categories: Record<typeof nativeEffectTypes[number], SoundCategory> = {
  impact: "impacts",
  rodSwing: "motion",
  waterDrop: "liquid",
  waterBubbles: "liquid",
  rulerPluck: "mechanisms",
  crumpleFoil: "friction",
  crumpleWrapper: "friction",
  crushCan: "friction",
};

// Generate library choices from engine defaults. No recording or catalog download is needed.
export const nativeEffectPresets = nativeEffectTypes.map(type => {
  const id = `native-effect-${type}`;
  const category = categories[type];
  const preview = (previews as Partial<Record<typeof type, number[]>>)[type] ?? [];
  return {
    id, type, category, preview,
    load(name: string) {
      const { root } = createTrack({ ...makeProject(name), duration: 0.01, master: 1 }, [], type, name);
      return { ...resourceFromProject(root, preview, id), category };
    },
  };
});
