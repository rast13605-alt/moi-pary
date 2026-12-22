const BUILD = 95;
const CACHE_NAME = 'moi-pary-v' + BUILD;
const MODULES = ['ai-library.js', 'ai-library-ui.js', 'app-data-queries.js', 'app-storage.js', 'study-insights.js'];
const ASSETS = ['./manifest.json', './icons/icon.svg', ...MODULES.map(name => './' + name + '?v=' + BUILD)];

async function installBuild() {
  const marker = 'moi-pary-build:' + BUILD;
  const document = await fetch('./index.html', { cache: 'no-store' });
  if (!document.ok || !(await document.clone().text()).includes(marker + ' ')) {
    throw new Error('Версия HTML ещё недоступна.');
  }
  const assets = await Promise.all(ASSETS.map(async path => {
    const response = await fetch(path, { cache: 'no-store' });
    if (!response.ok) throw new Error('Не удалось загрузить ' + path);
    if (MODULES.some(name => path.startsWith('./' + name + '?')) &&
        !(await response.clone().text()).includes(marker + ' ')) {
      throw new Error('Версия модуля не совпадает: ' + path);
    }
    return [path, response];
  }));
  const cache = await caches.open(CACHE_NAME);
  await Promise.all([
    cache.put('./index.html', document.clone()),
    cache.put('./', document),
    ...assets.map(([path, response]) => cache.put(path, response))
  ]);
}

self.addEventListener('install', event => {
  event.waitUntil(installBuild());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('moi-pary-v') && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const isDocument = request.mode === 'navigate' &&
    (url.pathname === scope.pathname || url.pathname === scope.pathname + 'index.html');
  if (isDocument) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      return await cache.match('./index.html') || fetch(request);
    })());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    return await cache.match(request) || fetch(request);
  })());
});
