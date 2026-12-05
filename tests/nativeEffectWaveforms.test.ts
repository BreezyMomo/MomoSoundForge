import { expect, it } from 'vitest';
import { renderProject } from '../src/engine';
import { renderLibrarySound, waveformThumbnail } from '../src/libraryAudition';
import { nativeEffectPresets } from '../src/nativeEffectPresets';
import { resourceProject } from '../src/soundResources';

it('keeps native preset thumbnails in sync with the default audition', async () => {
  for (const preset of nativeEffectPresets) {
    const resource = preset.load(preset.type);
    const rendered = await renderLibrarySound(resourceProject(resource, true), async project => renderProject(project));
    expect(resource.preview, preset.type).toEqual(waveformThumbnail(rendered));
    expect(resource.preview.some(value => value !== 0), preset.type).toBe(true);
  }
});
