import { createHash } from "node:crypto";
import type { Plugin } from "vite";

/** The studio and render worker can cold-start from the same static distribution offline. */
export function studioOffline(): Plugin {
  return {
    name: "soundforge-studio-offline",
    apply: "build",
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const files = Object.keys(bundle)
          .filter(
            (file) =>
              file === "index.html" || file.startsWith("licenses/") ||
              (file.startsWith("assets/") &&
                !file.includes("ffmpeg-core") &&
                !file.endsWith(".map")),
          )
          .sort();
        const html = bundle["index.html"];
        if (!html || html.type !== "asset")
          throw Error("Missing studio entry page");
        const version = createHash("sha256")
          .update("revalidate-unversioned-files-v1\0")
          .update(files.join("\n"))
          .update(html.source)
          .digest("hex")
          .slice(0, 16);
        const worker = `
const base = self.registration.scope;
const prefix = 'momo-studio:' + new URL(base).pathname + ':';
const onlinePrefix = prefix + 'online-navigation:';
const cacheName = onlinePrefix + ${JSON.stringify(version)};
const index = new URL('index.html', base).href;
const hashedAssets = new URL('assets/', base).href;
const files = ${JSON.stringify(files)}.map(file => new URL(file, base).href);
const assets = new Set(files);

async function previousCaches() {
  return (await caches.keys()).filter(key => key.startsWith(prefix) && key !== cacheName);
}

async function isLegacyUpgrade(previous) {
  if (!previous.some(key => !key.startsWith(onlinePrefix))) return false;
  const shells = await Promise.all(previous.filter(key => key.startsWith(onlinePrefix))
    .map(cacheName => caches.match(index, {cacheName})));
  return !shells.some(Boolean);
}

self.addEventListener('install', event => {
  // The previous release may still have a fresh HTTP cache entry for index.html.
  // Keep immutable hashed assets reusable, but fetch the shell and license notices again.
  const requests = files.map(file => file.startsWith(hashedAssets) ? file : new Request(file, {cache: 'reload'}));
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(requests);
    // Only the old cache-first worker needs immediate replacement. Future workers
    // can wait for open editors to close while new navigations still get fresh HTML.
    if (await isLegacyUpgrade(await previousCaches())) await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const previous = await previousCaches();
    // Open legacy pages may still request their own hashed chunks after takeover.
    if (!(await isLegacyUpgrade(previous))) {
      for (const key of previous) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

async function navigate(request) {
  const response = await fetch(request, {cache: 'no-cache'}).catch(() => undefined);
  if (response && response.status < 500) return response;
  // Keep the fallback shell paired with the assets precached during install.
  return (await caches.match(index, {cacheName})) || response || Response.error();
}

async function serveHashedAsset(request) {
  const previous = await previousCaches();
  const responses = await Promise.all(previous.map(cacheName => caches.match(request, {cacheName})));
  return responses.find(Boolean) || fetch(request);
}

self.addEventListener('fetch', event => {
  if(event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const pageURL = url.origin + url.pathname;
  if (event.request.mode === 'navigate' && (pageURL === base || pageURL === index)) {
    event.respondWith(navigate(event.request));
  } else if (assets.has(url.href)) {
    event.respondWith(caches.match(url.href, {cacheName}).then(response => response || fetch(event.request)));
  } else if (url.href.startsWith(hashedAssets)) {
    event.respondWith(serveHashedAsset(event.request));
  }
});`;
        this.emitFile({
          type: "asset",
          fileName: "studio-sw.js",
          source: worker,
        });
      },
    },
  };
}
