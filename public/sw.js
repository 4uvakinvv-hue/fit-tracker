const CACHE = 'forma-web-v24-push1';
const ROOT = self.registration.scope;
const APP_SHELL = [
  ROOT,
  new URL('manifest.webmanifest', ROOT).href,
  ...['forma-32.png','forma-180.png','forma-192.png','forma-512.png','forma-maskable-512.png'].map(file=>new URL('icons/'+file,ROOT).href),
  new URL('splash-v1.8.jpg', ROOT).href,
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys
      .filter(key => key === 'forma-v21' || (key.startsWith('forma-web-') && key !== CACHE))
      .map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(ROOT) || request.headers.has('authorization')) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') {
        event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
      }
      return response;
    } catch (error) {
      const cached = await cache.match(request);
      if (cached) return cached;
      if (request.mode === 'navigate') {
        const shell = await cache.match(ROOT);
        if (shell) return shell;
      }
      throw error;
    }
  })());
});

self.addEventListener('push',event=>{
  let payload;try{payload=event.data?.json();}catch{return;}
  if(payload?.kind!=='forma-admin')return;
  const id=typeof payload.id==='string'&&(/^[a-f0-9-]{36}$/i.test(payload.id)||payload.id==='test')?payload.id:'notice';
  event.waitUntil(self.registration.showNotification('FORMA',{
    body:id==='test'?'Тестовое уведомление. Web Push работает.':'Новое личное уведомление. Открой приложение.',
    icon:new URL('icons/forma-192.png',ROOT).href,
    tag:'forma-admin-'+id,
    renotify:false,
    data:{kind:'forma-admin'}
  }));
});
self.addEventListener('notificationclick',event=>{
  if(event.notification.data?.kind!=='forma-admin')return;
  event.notification.close();
  event.waitUntil((async()=>{
    const tabs=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const client=tabs.find(tab=>tab.url.startsWith(ROOT)&&'focus' in tab);
    if(client){await client.focus();return;}
    await self.clients.openWindow(ROOT);
  })());
});
