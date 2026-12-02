import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import { studioOffline } from '../tools/studio-offline';

it('installs the current shell alongside its hashed assets when an earlier release was HTTP-cached', async () => {
  let worker = '';
  const generate = studioOffline().generateBundle;
  if (!generate || typeof generate === 'function') throw Error('Missing offline build hook');
  Reflect.apply(generate.handler, { emitFile: (file: {source: string}) => { worker = file.source; } }, [
    {}, { 'index.html': {type: 'asset', source: '<script src="./assets/app-new.js"></script>'},
      'assets/app-new.js': {}, 'licenses/fluidsynth/LICENSE.txt': {} },
  ]);
  const base = 'https://example.test/editor/';
  const installed = new Map<string, string>();
  const store = {
    async addAll(entries: (string | Request)[]) {
      for (const entry of entries) {
        const r = typeof entry === 'string' ? new Request(entry) : entry;
        const path = r.url.slice(base.length);
        const old = path === 'index.html' || path.startsWith('licenses/');
        installed.set(path, old && r.cache !== 'reload' ? 'previous release' : 'current release');
      }
    },
  };
  const events = new Map<string, (e: {waitUntil: (p: Promise<void>) => void}) => void>();
  runInNewContext(worker, { URL, Request, caches: {open: async () => store},
    self: {registration: {scope: base}, addEventListener: (type: string, handler: () => void) => events.set(type, handler)} });
  let ready: Promise<void> | undefined;
  events.get('install')!({waitUntil: p => { ready = p; }});
  await ready;
  expect(Object.fromEntries(installed)).toEqual({
    'index.html': 'current release', 'assets/app-new.js': 'current release', 'licenses/fluidsynth/LICENSE.txt': 'current release',
  });
});
