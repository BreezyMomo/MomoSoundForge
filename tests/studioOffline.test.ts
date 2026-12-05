import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
import { studioOffline } from '../tools/studio-offline';

function workerSource() {
  let worker = '';
  const generate = studioOffline().generateBundle;
  if (!generate || typeof generate === 'function') throw Error('Missing offline build hook');
  Reflect.apply(generate.handler, { emitFile: (file: {source: string}) => { worker = file.source; } }, [
    {}, { 'index.html': {type: 'asset', source: '<script src="./assets/app-new.js"></script>'},
      'assets/app-new.js': {}, 'licenses/fluidsynth/LICENSE.txt': {} },
  ]);
  return worker;
}

const base = 'https://example.test/editor/';
const cachePrefix = 'momo-studio:/editor/:';
type Entries = Record<string, string>;

function simulateWorker(previous: Record<string, Entries> = {}) {
  const stores = new Map(Object.entries(previous));
  const installed: Entries = {};
  const fetch = vi.fn<typeof globalThis.fetch>();
  const skipWaiting = vi.fn(async () => {});
  const claim = vi.fn(async () => {});
  const events = new Map<string, (event: unknown) => void>();
  runInNewContext(workerSource(), {
    URL, Request, Response, fetch,
    caches: {
      async open(name: string) {
        stores.set(name, installed);
        return {
          async addAll(entries: (string | Request)[]) {
            for (const entry of entries) {
              const request = typeof entry === 'string' ? new Request(entry) : entry;
              const path = request.url.slice(base.length);
              const unversioned = path === 'index.html' || path.startsWith('licenses/');
              installed[path] = unversioned && request.cache !== 'reload' ? 'previous release' : 'current release';
            }
          },
        };
      },
      async keys() { return [...stores.keys()]; },
      async match(input: string | Request, {cacheName}: {cacheName: string}) {
        const url = typeof input === 'string' ? input : input.url;
        const value = stores.get(cacheName)?.[url.slice(base.length)];
        return value === undefined ? undefined : new Response(value);
      },
      async delete(name: string) { return stores.delete(name); },
    },
    self: {
      registration: {scope: base}, skipWaiting, clients: {claim},
      addEventListener: (type: string, handler: (event: unknown) => void) => events.set(type, handler),
    },
  });
  function lifecycle(type: 'install' | 'activate') {
    let ready: Promise<void> | undefined;
    events.get(type)!({waitUntil: (promise: Promise<void>) => { ready = promise; }});
    return ready;
  }
  function request(path: string, mode: 'navigate' | 'same-origin' = 'navigate') {
    let response: Promise<Response> | undefined;
    events.get('fetch')!({request: {url: new URL(path, base).href, method: 'GET', mode},
      respondWith: (promise: Promise<Response>) => { response = promise; }});
    if (!response) throw Error('Request was not handled');
    return response;
  }
  return {installed, stores, fetch, skipWaiting, claim, lifecycle, request};
}

it('installs the current shell alongside its hashed assets when an earlier release was HTTP-cached', async () => {
  const {installed, lifecycle} = simulateWorker();
  await lifecycle('install');
  expect(installed).toEqual({
    'index.html': 'current release', 'assets/app-new.js': 'current release', 'licenses/fluidsynth/LICENSE.txt': 'current release',
  });
});

it('rechecks the network on canonical navigations and falls back to the precached release', async () => {
  const {fetch, lifecycle, request} = simulateWorker();
  await lifecycle('install');
  fetch.mockResolvedValueOnce(new Response('next release'));
  expect(await (await request('')).text()).toBe('next release');
  expect(fetch).toHaveBeenLastCalledWith(expect.objectContaining({url: base}), {cache: 'no-cache'});

  fetch.mockRejectedValueOnce(new TypeError('offline'));
  expect(await (await request('index.html')).text()).toBe('current release');
  fetch.mockResolvedValueOnce(new Response(null, {status: 503}));
  expect(await (await request('')).text()).toBe('current release');
});

it('takes over a legacy worker without removing its assets while a legacy tab is open', async () => {
  const oldCache = cachePrefix + 'legacy';
  const failedInstall = cachePrefix + 'online-navigation:failed';
  const legacy = simulateWorker({[oldCache]: {'index.html': 'legacy shell', 'assets/old.js': 'old chunk'}, [failedInstall]: {}});
  await legacy.lifecycle('install');
  expect(legacy.skipWaiting).toHaveBeenCalledOnce();
  await legacy.lifecycle('activate');
  expect(legacy.claim).toHaveBeenCalledOnce();
  expect(await (await legacy.request('assets/old.js', 'same-origin')).text()).toBe('old chunk');
  expect(legacy.fetch).not.toHaveBeenCalled();

  const currentCache = cachePrefix + 'online-navigation:current';
  const unrelatedCache = 'momo-studio:/other/:cache';
  const next = simulateWorker({[oldCache]: {}, [currentCache]: {'index.html': 'current shell'}, [unrelatedCache]: {}});
  await next.lifecycle('install');
  expect(next.skipWaiting).not.toHaveBeenCalled();
  await next.lifecycle('activate');
  expect(next.stores.has(oldCache)).toBe(false);
  expect(next.stores.has(currentCache)).toBe(false);
  expect(next.stores.has(unrelatedCache)).toBe(true);
});
