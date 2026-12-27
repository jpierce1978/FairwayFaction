const CACHE = 'fairway-field-beta-v2-scramble';
const FILES = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './model.js',
  './engine/src/games/core/completion.js',
  './engine/src/games/core/competitions.js',
  './engine/src/games/core/individual.js',
  './engine/src/games/best-ball/index.js',
  './engine/src/games/stroke-play/index.js',
  './engine/src/games/modified-stableford/index.js',
  './engine/src/types/validation.js',
  './engine/src/games/catalog/gameGuides.js',
];
self.addEventListener('install', (event) =>
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(() => caches.match('./index.html')));
    return;
  }
  if (FILES.some((f) => new URL(f, self.location.href).pathname === url.pathname)) {
    event.respondWith(
      caches.match(event.request, { ignoreSearch: true }).then((r) => r || fetch(event.request)),
    );
  }
});
