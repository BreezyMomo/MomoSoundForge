import bundle from "@momo/supercollider-library/bundle.json";
import { createRemoteLoader, parseRemoteIndex, type RemoteLoadOptions } from "./remoteLibrary";
import { parseResource, type SoundResource } from "./soundResources";
import type { SynthDefinition } from "./synthesizers";
import type { InstrumentDefinition } from "./soundDefinitions";
import { isSoundCategory } from "./libraryPreferences";

type Label = {
  role: "source" | "effect" | "instrument";
  family: string;
  controls: string[];
  englishControls: string[];
  enginePreset?: string;
  libraryKey?: string;
};
const labels = bundle.labels as Record<string, Label>;
const files: Record<string, string> = bundle.files;
// Definitions ship with the editor. Recordings use the same verified loader as subscriptions.
const base = "https://bundled.invalid/index.json";
const index = parseRemoteIndex(bundle.index, base);
const distribution = bundle as { audioBase?: string; developmentAudio?: string[] };
const recordings = new Set(index.audio.map(item => item.file));
const developmentAudio = new Set(import.meta.env?.DEV ? distribution.developmentAudio : []);
export const bundledCredits = distribution.audioBase && new URL("credits.html", distribution.audioBase).href;
const read = createRemoteLoader(index, base, async (url, options) => {
  const path = new URL(String(url)).pathname.slice(1);
  const bytes = files[path];
  if (bytes) return new Response(Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)));
  if (developmentAudio.has(path))
    return fetch(import.meta.env.BASE_URL + "__instrument_samples/" + path, options);
  if (recordings.has(path) && distribution.audioBase)
    return fetch(new URL(path, distribution.audioBase), options);
  throw Error("remote.missing");
});

function nameControls(voice: SynthDefinition | undefined, names: string[]) {
  const program = voice?.scProgram;
  if (program?.voice === "authored-v1")
    program.controls?.forEach((p, i) => {
      if (names[i]) p.name = names[i];
    });
}

export const bundledEntries = index.entries.map((entry) => {
  const label = labels[entry.id];
  return {
    id: entry.id,
    contentId: entry.contentId,
    kind: entry.kind,
    generation: entry.generation ?? "synth",
    role: label.role === "source" ? "effect" as const : label.role,
    enginePreset: label.enginePreset,
    libraryKey: label.libraryKey,
    category: entry.category,
    preview: entry.preview,
    variantGroup: entry.variantGroup,
    family: label.family,
    names: entry.names!,
    description: entry.description,
    controls: { zh: label.controls, en: label.englishControls },
    search: [
      entry.name,
      entry.names?.en,
      entry.category,
      label.family,
      entry.description,
      ...label.controls,
      ...label.englishControls,
    ].join(" "),
    describe: (english: boolean) =>
      (english ? label.englishControls : label.controls).join(
        english ? " · " : "、",
      ),
    async load(english: boolean, complete = false, options?: RemoteLoadOptions): Promise<SoundResource> {
      const resource = await read(entry, complete, options);
      if (english) {
        resource.name = entry.names?.en ?? entry.name;
        if (!isSoundCategory(resource.category)) resource.category = label.family;
        resource.description = label.englishControls.join(" · ");
        if (resource.kind === "instrument") {
          for (const r of (resource.payload as InstrumentDefinition).instrument
            .regions)
            nameControls(r.synth, label.englishControls);
        } else if (resource.kind === "synth")
          nameControls(
            resource.payload as SynthDefinition,
            label.englishControls,
          );
      }
      return parseResource(resource);
    },
  };
});
