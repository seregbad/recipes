// Целая версия приложения устанавливается до переключения кэша.
const CACHE = 'kuhnya-v33';
const SHELL = [
  './index.html', './desktop.html', './manifest.webmanifest', './manifest-desktop.webmanifest', './css/styles.css', './css/book.css?v=33', './css/desktop.css?v=33',
  './js/config.js', './js/vendor/supabase-2.45.4/supabase.js', './js/vendor/supabase-2.45.4/591.supabase.js', './js/ingredients.js?v=25', './js/seed.js', './js/seed-steps.js', './js/utils.js', './js/store.js?v=33', './js/ocr.js?v=33', './js/receipt.js?v=33', './js/receipt-files.js?v=28', './js/recipe-extract.js', './js/recipe-import.js', './js/measures.js', './js/prices.js?v=29', './js/app.js?v=33', './js/shopping-input.js?v=32', './js/desktop.js?v=33',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png',
];
const CDN = 'https://cdn.jsdelivr.net/';
// тяжёлые библиотеки и модели распознавания: версии зафиксированы, храним отдельно и не удаляем при обновлении приложения
const LIBS = 'kuhnya-libs-v1';
const KEEP = [CACHE, LIBS, 'kuhnya-ocr-v1'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL.map(path => new Request(path, { cache: 'reload' })));
    // Не активируем смесь старой разметки и нового кода при обновлении Pages.
    const version = CACHE.split('-v')[1];
    for (const page of ['./index.html', './desktop.html']) {
      const html = await (await cache.match(page)).text();
      if (!html.includes('js/app.js?v=' + version + '"')) throw Error('Страница ещё не обновилась');
    }
    const app = await (await cache.match('./js/app.js?v=' + version)).text();
    if (!app.includes("const APP_VERSION = 'v" + version + "'")) throw Error('Скрипт ещё не обновился');
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => /^kuhnya-v\d+$/.test(k) && !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const root = new URL('./', self.location.href);
const shellURLs = new Set(SHELL.map(path => new URL(path, root).href));

self.addEventListener('message', e => {
  if (e.data === 'version') e.ports[0]?.postMessage(CACHE.split('-v')[1]);
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.searchParams.has('nocache') && req.mode !== 'navigate') return;

  // Библиотеки и модели сохраняются только после первого использования.
  if (req.url.startsWith(CDN) || req.url.startsWith(root.href + 'ocr/')) {
    if (req.headers.has('range')) return;
    e.respondWith((async () => {
      const cache = await caches.open(LIBS).catch(() => null);
      const hit = await cache?.match(req).catch(() => null);
      if (hit) return hit;
      const res = await fetch(req);
      if (cache && res.ok && res.type !== 'opaque') {
        e.waitUntil(cache.put(req, res.clone()).catch(() => {}));
      }
      return res;
    })());
    return;
  }

  // Даже при зависшей сети открываем локальную версию. Обновления проверяет app.js.
  if (req.mode === 'navigate') {
    url.search = url.hash = '';
    if (url.href === root.href) url.pathname += 'index.html';
  }
  if (shellURLs.has(url.href)) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE).catch(() => null);
      const hit = await cache?.match(url.href).catch(() => null);
      if (hit) return hit;
      const res = await fetch(req, { cache: 'reload' });
      if (cache && res.ok) e.waitUntil(cache.put(url.href, res.clone()).catch(() => {}));
      return res;
    })());
  }
  // запросы к базе Supabase не кэшируем — это живые данные
});
