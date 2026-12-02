import { renderProject } from "./engine";
import type { Project } from "./model";
import wasmUrl from "supersonic-scsynth-core/wasm/clockwork-scsynth.wasm?url";
import { usesSuperCollider } from "./supercollider/program";
import { prepareScEngine } from "./supercollider/runtime";
import fluidUrl from "./soundfont/fluidsynth-2.6.3.wasm?url";
import { prepareSoundFontEngine, usesSoundFont } from "./soundfont/runtime";
self.onmessage = async (event: MessageEvent<{ id: number; project: Project }>) => {
  const { id, project } = event.data;
  try {
    if (usesSoundFont(project)) await prepareSoundFontEngine(async () => {
      const response = await fetch(fluidUrl);
      if (!response.ok) throw Error("error.soundFontRuntime");
      return response.arrayBuffer();
    });
    if (usesSuperCollider(project)) await prepareScEngine(async () => {
      const response = await fetch(wasmUrl);
      if (!response.ok) throw Error("error.scRuntime");
      return response.arrayBuffer();
    });
    const result = renderProject(project);
    self.postMessage(
      { id, result },
      {
        transfer: [
          ...new Set([
            result.left.buffer,
            result.right.buffer,
            ...Object.values(result.inputs).map((x) => x.buffer),
            ...Object.values(result.processedLayers ?? {}).map((x) => x.buffer),
          ]),
        ],
      },
    );
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error && ["error.renderBudget","error.scVersion","error.scRuntime","error.scSignal","error.soundFontRuntime"].includes(error.message) ? error.message : "error.render" });
  }
};
