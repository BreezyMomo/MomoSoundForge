const mirror = 'https://audio.breezymomo.com/';
const legacy = 'https://breezymomo.github.io/';
const effectsBase = legacy + 'MomoSoundForge-assets-effects/2026.12.05-1/';

export const officialRecordingLibrary = {
  id: 'official-effect-recordings',
  name: 'SoundForge 实录音效',
  url: effectsBase + 'recordings-2026.12.26-1.json',
  libraryId: 'momo-soundforge-effects-recordings',
  enabled: true,
  official: true,
  autoName: true,
};

const supplemental = [
  ['vcsl-harp-sax', 'momo-vcsl-harp-sax'],
  ['vcsl-winds', 'vcsl-winds'],
  ['vcsl-plucked', 'vcsl-plucked'],
  ['vcsl-keyboards', 'vcsl-keyboards'],
  ['vcsl-harpsichords', 'vcsl-harpsichords'],
  ['vcsl-piano-knight', 'vcsl-piano-knight'],
  ['vcsl-piano-steinway', 'vcsl-piano-steinway'],
  ['vcsl-piano-steinway-2', 'vcsl-piano-steinway-2'],
  ['vcsl-piano-yamaha', 'vcsl-piano-yamaha'],
  ['vcsl-mallets', 'vcsl-mallets'],
  ['vcsl-percussion', 'vcsl-percussion'],
  ['vcsl-timpani', 'vcsl-timpani'],
].map(([slug, libraryId]) => ({ path: `MomoSoundForge-assets-${slug}/`, libraryId }));

const moves = new Map<string, { url: string; libraryId: string }>([
  [legacy + 'MomoSoundForge-assets/index.json', { url: mirror + 'index.json', libraryId: 'momo-official-sounds' }],
  ...supplemental.map(({ path, libraryId }): [string, { url: string; libraryId: string }] => [
    legacy + path + 'index.json', { url: mirror + path + 'index.json', libraryId },
  ]),
]);

export function relocatedSoundLibrary(url: string, libraryId?: string, subscriptionId?: string) {
  // Advance only the installed default. An explicitly pinned old catalog or custom mirror stays put.
  if (subscriptionId === officialRecordingLibrary.id && url === effectsBase + 'recordings.json' &&
      (!libraryId || libraryId === officialRecordingLibrary.libraryId)) {
    return {url: officialRecordingLibrary.url, libraryId: officialRecordingLibrary.libraryId};
  }
  const moved = moves.get(url);
  if (moved && (libraryId === undefined || libraryId === moved.libraryId)) return moved;
}

/** Only retire entries created by the former installer. User-added entries have UUIDs. */
export function isFormerDefault(id: string, url: string, libraryId?: string) {
  const primary = id === 'official';
  if (!primary && !/^external-\d+$/.test(id)) return false;
  for (const entry of moves.values()) {
    if (primary !== (entry.libraryId === 'momo-official-sounds')) continue;
    if (entry.url === url && (!libraryId || entry.libraryId === libraryId)) return true;
  }
  return false;
}
