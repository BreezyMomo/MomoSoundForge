import { writeFile } from 'node:fs/promises';
import { renderProject } from '../src/engine';
import { renderLibrarySound, waveformThumbnail } from '../src/libraryAudition';
import { nativeEffectPresets } from '../src/nativeEffectPresets';
import { resourceProject } from '../src/soundResources';

const previews: Record<string, number[]> = {};
for (const preset of nativeEffectPresets) {
  const project = resourceProject(preset.load(preset.type), true);
  const audio = await renderLibrarySound(project, async value => renderProject(value));
  const preview = waveformThumbnail(audio);
  if (!preview.some(value => value !== 0)) throw new Error(`Silent preview: ${preset.type}`);
  previews[preset.type] = preview;
}
const rows = Object.entries(previews).map(([type, preview]) => `  ${JSON.stringify(type)}: ${JSON.stringify(preview)}`);
await writeFile('src/nativeEffectWaveforms.json', `{\n${rows.join(',\n')}\n}\n`);
