// Сервис-воркер: приложение открывается и без интернета.
// Свои файлы — «сначала сеть, потом кэш» (обновления видны сразу, офлайн берётся сохранённая копия).
// После изменения файлов можно поднять версию, чтобы старый кэш удалился.
const CACHE = 'kuhnya-v32';
const SHELL = [
  './', './index.html', './desktop.html', './manifest.webmanifest', './manifest-desktop.webmanifest', './css/styles.css', './css/book.css?v=32', './css/desktop.css?v=32',
  './js/config.js', './js/ingredients.js?v=25', './js/seed.js', './js/seed-steps.js', './js/utils.js', './js/store.js?v=31', './js/ocr.js', './js/receipt.js', './js/receipt-files.js?v=28', './js/recipe-extract.js', './js/recipe-import.js', './js/measures.js', './js/prices.js?v=29', './js/app.js?v=32', './js/shopping-input.js?v=32', './js/desktop.js?v=32',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png',
];
const CDN = 'https://cdn.jsdelivr.net/';
// тяжёлые библиотеки и модели распознавания: версии зафиксированы, храним отдельно и не удаляем при обновлении приложения
const LIBS = 'kuhnya-libs-v1';
const KEEP = [CACHE, LIBS, 'kuhnya-ocr-v1'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map(path => new Request(path, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => /^kuhnya-v\d+$/.test(k) && !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.searchParams.has('nocache') && req.mode !== 'navigate') return; // проверка связи: только настоящая сеть

  // библиотеки с CDN и папка ocr/ — берём из кэша, в сеть идём только в первый раз
  if (req.url.startsWith(CDN) || (url.origin === self.location.origin && url.pathname.includes('/ocr/'))) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(LIBS).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }

  // свои файлы
  if (url.origin === self.location.origin) {
    const page = req.mode === 'navigate';
    const key = page ? (url.pathname.endsWith('/desktop.html') ? './desktop.html' : './index.html') : req;
    e.respondWith(
      fetch(req, page ? { cache: 'no-store' } : {}).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
        return res;
      }).catch(() => caches.open(CACHE).then(c => c.match(key).then(hit => hit || c.match(key, { ignoreSearch:true }))))
    );
  }
  // запросы к базе Supabase не кэшируем — это живые данные
});
