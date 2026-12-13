// Целая версия приложения устанавливается до переключения кэша.
const CACHE = 'kuhnya-v34';
const SHELL = [
  './index.html', './desktop.html', './manifest.webmanifest', './manifest-desktop.webmanifest', './css/styles.css', './css/book.css?v=33', './css/desktop.css?v=33',
  './js/config.js', './js/vendor/supabase-2.45.4/supabase.js', './js/vendor/supabase-2.45.4/591.supabase.js', './js/ingredients.js?v=25', './js/seed.js', './js/seed-steps.js', './js/utils.js', './js/store.js?v=33', './js/ocr.js?v=33', './js/receipt.js?v=33', './js/receipt-files.js?v=28', './js/recipe-extract.js', './js/recipe-import.js', './js/measures.js', './js/prices.js?v=29', './js/app.js?v=34', './js/shopping-input.js?v=32', './js/desktop.js?v=33',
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
    for (const path of SHELL) {
      if (!await checked(await cache.match(path), path.endsWith('.html'))) throw Error('Неполная загрузка ' + path);
    }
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

  // Не подменяем аварийный вход сохранённой страницей.
  if (req.mode === 'navigate') {
    url.search = url.hash = '';
    if (url.href === root.href) url.pathname += 'index.html';
  }
  if (shellURLs.has(url.href)) {
    e.respondWith(openFile(req, url));
  }
  // запросы к базе Supabase не кэшируем — это живые данные
});

async function checked(response, page) {
  if (!response?.ok) return null;
  const body = await response.clone().arrayBuffer();
  if (!body.byteLength) return null;
  if (page) {
    const text = new TextDecoder().decode(body);
    if (!text.includes('id="view"') || !text.includes('js/app.js?v=')) return null;
  }
  return response;
}

async function openFile(req, url) {
  const page = req.mode === 'navigate';
  const saved = caches.open(CACHE).then(c => c.match(url.href))
    .then(res => checked(res, page)).catch(() => null);
  const timeout = ms => new Promise(resolve => setTimeout(resolve, ms, null));
  // Если хранилище зависло, скрипты и стили можно получить напрямую.
  if (!page) {
    const hit = await Promise.race([saved, timeout(1200)]);
    if (hit) return hit;
  }
  const network = fetch(req, { cache: 'no-store' }).then(res => checked(res, page)).catch(() => null);
  // При нормальной связи берём свежую страницу. На медленной сети не ждём дольше 0,9 с.
  const fresh = await Promise.race([network, timeout(page ? 900 : 10000)]);
  if (fresh) return fresh;
  const fallback = await Promise.race([saved, timeout(500)]);
  if (fallback) return fallback;
  const late = await Promise.race([network, timeout(7000)]);
  if (late) return late;
  if (!page) return Response.error();
  return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="padding:24px;font:18px system-ui;background:#fff7ec;color:#422"><h2>Наша кухня</h2>Не удалось открыть приложение. Проверьте интернет.<p><a href="./open.html">Открыть без кэша</a></p>', {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
