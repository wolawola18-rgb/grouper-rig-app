// Service worker：預先存好網頁用到的所有檔案，沒有網路也能從主畫面圖示開啟。
// VERSION 和 PRECACHE 由 tools/stamp-sw.js 產生，改了任何檔案、commit 前都要跑一次。
const VERSION = '3baf60a960e6';
const PRECACHE = [
  './css/app.css',
  './css/log.css',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './js/csv.js',
  './js/geo.js',
  './js/logstore.js',
  './js/model.js',
  './js/moon.js',
  './js/ocean.js',
  './js/ports.js',
  './js/sanchai.js',
  './js/sea.js',
  './js/tail.js',
  './js/tide.js',
  './js/ui-log.js',
  './js/ui-wavetest.js',
  './js/wave-analysis.js',
  './js/wave-run.js',
  './js/wave-sensor.js',
  './log.html',
  './log.webmanifest',
  './wavetest.html',
];

const CACHE = `grouper-${VERSION}`;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('grouper-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// 頁面按「有新版本，按這裡更新」時送來
self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

// 同網域的 GET 先找快取；Open-Meteo 等外部網址一律走網路，不存快取
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).catch(() => {
      if (req.mode === 'navigate') return caches.match('./log.html');
      return Response.error();
    })),
  );
});
