import { t } from './i18n';
import { uid, type SampleAsset } from './model';
import { readResourceFile } from './resourcePackage';
import { resourceFromDefinition, resourceFromRecording, type SoundResource } from './soundResources';
import { compileAuthoredSynth, MAX_SC_SOURCE, STARTER_SC_SOURCE } from './supercollider/authoredSynth';
import { authoredSynth } from './synthesizers';

const audioExtensions = ['.wav', '.wave', '.mp3', '.ogg', '.oga', '.opus', '.flac', '.aac', '.m4a', '.aif', '.aiff', '.weba', '.webm'];
export const AUDIO_FILE_ACCEPT = ['audio/*', ...audioExtensions].join(',');
export const RESOURCE_FILE_ACCEPT = ['.sfresource', '.soundforge', '.scd', AUDIO_FILE_ACCEPT].join(',');

async function readScSource(file: File): Promise<SoundResource> {
  if (file.size > MAX_SC_SOURCE * 4) throw Error('resources.scBudget');
  const source = await file.text();
  if (source.length > MAX_SC_SOURCE) throw Error('resources.scBudget');
  let name: string;
  try {
    name = compileAuthoredSynth(source).name;
  } catch {
    // Retain unsupported code in an editable draft so the author can fix the reported line.
    name = file.name.replace(/\.scd$/i, '').slice(0, 120) || t('resources.scUntitled');
    const initial = authoredSynth(STARTER_SC_SOURCE, name, uid());
    return { ...resourceFromDefinition(initial), payload: { ...initial, scProgram: { ...initial.scProgram, source } } };
  }
  return resourceFromDefinition(authoredSynth(source, name, uid()));
}

export async function importLibraryFile(file: File, decodeAudio: (file: File) => Promise<SampleAsset>): Promise<SoundResource> {
  const extension = file.name.match(/\.[^.]+$/)?.[0].toLowerCase() ?? '';
  if (extension === '.sfresource' || extension === '.soundforge') return readResourceFile(file);
  if (extension === '.scd') return readScSource(file);
  if (file.type.startsWith('audio/') || audioExtensions.includes(extension))
    return resourceFromRecording(await decodeAudio(file));
  throw Error('resources.unsupportedFile');
}
