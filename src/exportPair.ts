import JSZip from "jszip";
import type { ExportSettings } from "./exportAudio";
import type { Project } from "./model";
import { safeFilename } from "./storage";

type NamedWork = Pick<Project, "name" | "loopRegion">;

export function exportFilename(project: NamedWork, settings: ExportSettings) {
  const prefix = safeFilename(settings.prefix || project.name);
  const suffix = project.loopRegion ? settings.loopOnly ? "loop" : "full" : "01";
  return `${prefix}_${suffix}.${settings.format}`;
}

export function exportPairFilename(project: NamedWork, settings: ExportSettings) {
  return `${safeFilename(settings.prefix || project.name)}_full_loop.zip`;
}

export async function packExportPair(
  project: Project,
  settings: ExportSettings,
  encode: (project: Project, settings: ExportSettings) => Promise<{ bytes: Uint8Array }>,
) {
  if (!project.loopRegion) throw Error("error.project");
  const zip = new JSZip();
  // Reuse the selected preview's cached encoding first, then render the other range.
  // Only return a download after both encodings succeed.
  for (const loopOnly of [settings.loopOnly, !settings.loopOnly]) {
    const range = { ...settings, loopOnly };
    const { bytes } = await encode(project, range);
    if (!bytes.byteLength) throw Error("error.encode");
    zip.file(exportFilename(project, range), bytes);
  }
  const bytes = await zip.generateAsync({ type: "arraybuffer", compression: "STORE" });
  return { bytes, filename: exportPairFilename(project, settings) };
}
