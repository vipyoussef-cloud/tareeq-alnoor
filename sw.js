/* نُور — service worker: offline shell + quran text + played audio */
const VERSION = 'noor-v2';
const SHELL = [
  './',
  'index.html',
  'css/style.css',
  'js/app.js',
  'data/quran.json',
  'manifest.webmanifest',
  'fonts/amiri-quran.woff2',
  'fonts/cairo-400.woff2',
  'icons/icon-192.png',
  'icons/icon-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await Promise.allSettled(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' }))));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const isAudio = (url) => /everyayah\.com\/data\/.+\.mp3$/.test(url);

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // audio: cache-first, fill cache in background
  if (isAudio(url.href)) {
    event.respondWith((async () => {
      const c = await caches.open(VERSION);
      const hit = await c.match(req.url, { ignoreVary: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res && (res.ok || res.type === 'opaque')) c.put(req.url, res.clone()).catch(() => {});
      return res;
    })());
    return;
  }

  if (url.origin !== self.location.origin) return;

  // app files: network-first with cache fallback, so updates land but offline still works
  event.respondWith((async () => {
    const c = await caches.open(VERSION);
    try {
      const res = await fetch(req);
      if (res && res.ok) c.put(req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      const hit = await c.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const shell = await c.match('index.html');
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
