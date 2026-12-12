/*
 * Offline service worker. Registered as sw.js?v=<build>; the build id names
 * the cache and is appended to every request so CDN caches are bypassed.
 */
'use strict';

const BUILD = new URL(self.location.href).searchParams.get('v') || 'dev';
const CACHE = 'billard-' + BUILD;
const ASSETS = [
  './',
  'index.html',
  'css/style.css',
  'js/version.js',
  'js/physics.js',
  'js/rules.js',
  'js/render.js',
  'js/audio.js',
  'js/storage.js',
  'js/update.js',
  'js/main.js',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await Promise.all(
        ASSETS.map(async (asset) => {
          const url = new URL(asset, self.registration.scope);
          const busted = new URL(url);
          busted.searchParams.set('v', BUILD);
          const res = await fetch(busted, { cache: 'no-store' });
          if (!res.ok) throw new Error(`${asset}: HTTP ${res.status}`);
          await cache.put(url.href, res);
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('billard-') && k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  const path = url.pathname.slice(new URL(self.registration.scope).pathname.length);
  if (path === 'version.json' || path === 'sw.js') return; // always network

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      if (req.mode === 'navigate') {
        const page = await cache.match(new URL('index.html', self.registration.scope).href);
        if (page) return page;
      }
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      return fetch(req);
    })()
  );
});
