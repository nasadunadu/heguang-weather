const CACHE_NAME = 'hgtc-shell-v58';
const PRECACHE_URLS = [
  './',
  './index.html',
  './theme-init.js',
  './manifest.webmanifest',
  './apple-touch-icon.png',
  './icon-192.png',
  './favicon-32.png',
  './calendar-assets/builtin/talisman-yellow-qilin.webp',
  './calendar-assets/builtin/talisman-purple-phoenix.webp',
  './calendar-assets/builtin/talisman-green-qinglong.webp',
  './calendar-assets/builtin/talisman-red-koi.webp',
  './calendar-assets/builtin/daily-art-demo.webp',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // 仅缓存同源静态资源；/api/* 同源动态接口、version.json 版本清单与外部实时气象 API 直连网络
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname.endsWith('/version.json')) return;

  // HTML 走 Network-First + no-store（绕过 iOS WebKit 磁盘启发式缓存，确保每次发布新版本第一时间拉到最新壳）
  if (req.mode === 'navigate' || url.pathname.endsWith('.html')) {
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  // 带 hash 的 JS/CSS 与背景图片走 Cache-First + 后台静默更新，实现 0.1 秒瞬开
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      });
    })
  );
});
