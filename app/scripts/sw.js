/*
 * Minutely service worker (template).
 *
 * `scripts/pwa.mjs` copies this file to dist/sw.js on every web build and fills in BUILD_ID and
 * PRECACHE. It is never registered by the development server.
 *
 * Strategy
 *  - App shell (index.html, JS/CSS bundles, icon fonts, icons) is precached at install time, so the
 *    installed app opens instantly and still starts with no connection.
 *  - Page navigations are network-first: a new deployment is picked up on the next launch, and the
 *    cached shell is only used when the network is unavailable.
 *  - Fingerprinted build files are cache-first (their names change whenever their content does).
 *  - Requests to other origins (the Supabase API, Storage uploads, Realtime) are not intercepted,
 *    so meeting data is never written to the service-worker cache.
 */
const BUILD_ID = '__BUILD_ID__';
const PRECACHE = '__PRECACHE__'; // replaced with the array of app-shell URLs
const CACHE = `minutely-${BUILD_ID}`;
const SHELL = '/index.html';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('minutely-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    // Single-page app: every route (/actions, /meeting/<id>, …) is rendered by index.html, so a host
    // without a rewrite rule (404) or no network at all both fall back to the cached shell.
    event.respondWith(
      fetch(request)
        .then((response) => (response.ok ? response : caches.match(SHELL).then((shell) => shell || response)))
        .catch(() => caches.match(SHELL)),
    );
    return;
  }

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then(
      (hit) =>
        hit ||
        fetch(request).then((response) => {
          const cacheable = response.ok && (url.pathname.startsWith('/_expo/') || url.pathname.startsWith('/assets/'));
          if (cacheable) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        }),
    ),
  );
});
