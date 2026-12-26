import JSZip from "jszip";
import type { ExportSettings } from "./exportAudio";
import type { Project, RenderResult } from "./model";
import { packProject } from "./resourcePackage";
import { safeFilename } from "./storage";

type ChosenVariation = { project: Project; number: number };
type Encode = (project: Project, settings: ExportSettings) =>
  Promise<{ bytes: Uint8Array; output: Pick<RenderResult, "sampleRate" | "left"> }>;

/** Keep each card's original one-based number, even with gaps in the selection. */
export async function packSelectedVariations(
  selected: readonly ChosenVariation[], settings: ExportSettings, encode: Encode,
) {
  const numbers = new Set<number>();
  if (!selected.length || selected.length > 5) throw Error("error.project");
  for (const { number, project } of selected) {
    if (!project || !Number.isInteger(number) || number < 1 || number > 5 || numbers.has(number))
      throw Error("error.project");
    numbers.add(number);
  }
  const zip = new JSZip(), variations = [];
  for (const { project, number } of selected) {
    const stem = safeFilename(settings.prefix || project.name) + "_" + String(number).padStart(2, "0");
    const file = stem + "." + settings.format, document = stem + ".soundforge";
    const { output, bytes } = await encode(project, settings);
    if (!bytes.byteLength) throw Error("error.encode");
    zip.file(file, bytes);
    zip.file(document, await packProject(project));
    variations.push({
      file, project: document, seed: project.seed, sampleRate: output.sampleRate,
      duration: output.left.length / output.sampleRate,
    });
  }
  zip.file("manifest.json", JSON.stringify({
    schema: "momo.soundforge-pack/v1", format: settings.format, channels: settings.mono ? 1 : 2,
    settings, variations,
  }, null, 2));
  return zip.generateAsync({ type: "blob", compression: "STORE" });
}
