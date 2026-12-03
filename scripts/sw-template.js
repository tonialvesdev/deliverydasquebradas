/*
 * Service worker do Delivery das Quebradas (gerado no build pelo vite.config.ts a partir deste modelo).
 *
 * Guarda os arquivos do sistema (JS, CSS, fontes) para a tela abrir mesmo sem internet.
 * - Navegação (abrir uma página): tenta o servidor primeiro; sem conexão, usa a última cópia.
 * - /assets/*: nomes com hash, nunca mudam; vem do cache e só baixa o que faltar.
 * - /api/*: nunca passa por aqui (os dados sem conexão são tratados em src/services/api).
 * Cada build tem uma versão própria: ao publicar uma versão nova, as cópias antigas são apagadas.
 */
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const CACHE = `deliverydq-app-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // Um arquivo que falhe não impede os outros: o que faltar é guardado quando for usado.
      await Promise.allSettled(['/', ...PRECACHE].map((url) => cache.add(new Request(url, { cache: 'reload' }))));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names.filter((name) => name.startsWith('deliverydq-app-') && name !== CACHE).map((name) => caches.delete(name))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return;

  // A Central e o app do entregador são outros pacotes (outro HTML): o service worker do gestor não guarda nem
  // substitui essas páginas, senão sem internet abriria o gestor no lugar delas.
  const outroApp =
    /^\/(central|admin)(\/|$)/.test(url.pathname) ||
    (/^\/entregador(\/|$)/.test(url.pathname) && !/^\/entregador\/[A-Za-z0-9_-]{20,64}\/?$/.test(url.pathname));
  if (request.mode === 'navigate' && outroApp) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          // Todas as rotas do sistema entregam o mesmo index.html: guarda como "/".
          // O cardápio público (/pedido/loja) vem com a prévia do link da loja no <head>: essa cópia não serve de "/" para o painel.
          // A página do entregador vem com a localização liberada no cabeçalho: também não serve de "/".
          if (response.ok && !url.pathname.startsWith('/pedido/') && !url.pathname.startsWith('/entregador/'))
            void caches.open(CACHE).then((cache) => cache.put('/', response.clone()));
          return response;
        } catch {
          return (await caches.match('/')) || Response.error();
        }
      })()
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (
        response.ok &&
        (url.pathname.startsWith('/assets/') || /\.(png|svg|ico|woff2?|webp|jpg)$/.test(url.pathname))
      ) {
        void caches.open(CACHE).then((cache) => cache.put(request, response.clone()));
      }
      return response;
    })()
  );
});

/*
 * Aviso no celular do cliente (Web Push): a página de acompanhamento do pedido liga, o servidor manda uma
 * mensagem a cada etapa e este código mostra a notificação, mesmo com a página fechada. Tocar abre o pedido.
 */
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'Delivery das Quebradas', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Seu pedido';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      icon: '/icon-192.png',
      badge: '/favicon-48.png',
      tag: data.tag || 'pedido',
      renotify: true,
      data: { url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/' }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((client) => client.url === target);
      if (open) return open.focus();
      return self.clients.openWindow(target);
    })()
  );
});
