import bundle from "@momo/supercollider-library/bundle.json";
import { createRemoteLoader, parseRemoteIndex } from "./remoteLibrary";
import { parseResource, type SoundResource } from "./soundResources";
import type { SynthDefinition } from "./synthesizers";
import type { InstrumentDefinition } from "./soundDefinitions";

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
// The ordinary remote loader verifies size, SHA-256 and graph closure. Its transport here
// only reads bytes packaged with the application, including on the first offline audition.
const base = "https://bundled.invalid/index.json";
const index = parseRemoteIndex(bundle.index, base);
const read = createRemoteLoader(index, base, async (url) => {
  const path = new URL(String(url)).pathname.slice(1);
  const bytes = files[path];
  if (!bytes) throw Error("remote.missing");
  return new Response(Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)));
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
    role: label.role === "source" ? "effect" as const : label.role,
    enginePreset: label.enginePreset,
    libraryKey: label.libraryKey,
    category: entry.category,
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
    async load(english: boolean): Promise<SoundResource> {
      const resource = await read(entry);
      if (english) {
        resource.name = entry.names?.en ?? entry.name;
        resource.category = label.family;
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
