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
const cacheName = prefix + ${JSON.stringify(version)};
const files = ${JSON.stringify(files)}.map(file => new URL(file, base).href);
const assets = new Set(files);
self.addEventListener('install', event => {
  // The previous release may still have a fresh HTTP cache entry for index.html.
  // Keep immutable hashed assets reusable, but fetch the shell and license notices again.
  const hashedAssets = new URL('assets/', base).href;
  const requests = files.map(file => file.startsWith(hashedAssets) ? file : new Request(file, {cache: 'reload'}));
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(requests)));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if(key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  if(event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const page = event.request.mode === 'navigate' && (url.origin + url.pathname === base || url.origin + url.pathname === new URL('index.html', base).href);
  const key = page ? new URL('index.html', base).href : url.href;
  if(assets.has(key)) event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(key)) || fetch(event.request)));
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
