// Service Worker: macht KraftLog offline-fähig.
// Bei jeder Änderung an App-Dateien VERSION erhöhen, damit das iPhone die neue Version lädt.
const VERSION = 'kraftlog-v1.0.0';

const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/base.css',
  './css/training.css',
  './css/plans.css',
  './css/coach.css',
  './css/nutrition.css',
  './css/stats.css',
  './css/profile.css',
  './js/app.js',
  './js/store.js',
  './js/backup.js',
  './js/ui.js',
  './js/util.js',
  './js/ai.js',
  './js/history.js',
  './js/plan-utils.js',
  './js/exercise-picker.js',
  './js/charts.js',
  './js/data/exercises.js',
  './js/data/foods.js',
  './js/views/training.js',
  './js/views/timer.js',
  './js/views/plans.js',
  './js/views/plan-generator.js',
  './js/views/coach.js',
  './js/views/nutrition.js',
  './js/views/stats.js',
  './js/views/profile.js',
  './vendor/anthropic-sdk.js',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      // cache: 'reload' → am HTTP-Cache vorbei, damit nach einem Update keine veralteten Dateien vorgehalten werden
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Nur eigene Dateien cachen – API-Aufrufe (z. B. KI-Coach) gehen immer ins Netz.
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(VERSION).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => {
        if (req.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      });
    })
  );
});
