/* ManChat push-only service worker. No caching or interception of private API requests. */
// Never parse or expose push content, including notification category.
self.addEventListener('push', event => {
  event.waitUntil(self.registration.showNotification('ManChat', {
    body: 'You have a new notification', icon: '/favicon.svg', data: {type:'generic'}
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const target = new URL('/', self.location.origin).href;
    const windows = await self.clients.matchAll({type:'window', includeUncontrolled:true});
    const existing = windows.find(client => client.url === target);
    if (existing) { try { await existing.focus(); return; } catch { /* open instead */ } }
    await self.clients.openWindow(target);
  })());
});

// ManChat PWA4 offline fallback - CSP refresh v2
const mcOfflineCache = 'manchat-offline-v1';
self.addEventListener('install', event => {
  event.waitUntil(caches.open(mcOfflineCache).then(cache => cache.add(new Request('/offline.html', {cache:'reload'}))));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (mcStaticRequest(request)) { event.respondWith(mcServeStatic(request)); return; }
  const url = new URL(request.url);
  if (request.method !== 'GET' || request.mode !== 'navigate' || url.origin !== self.location.origin || url.pathname !== '/') return;
  event.respondWith(fetch(request).catch(async () => {
    const cache = await caches.open(mcOfflineCache);
    return (await cache.match('/offline.html')) || new Response('ManChat is offline. Try again when connected.', {status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
  }));
});
// ManChat PWA5 static cache
const mcStaticCache='manchat-static-v1';
const mcPublicIcons=new Set(['/favicon.svg','/icons/icon-192.png','/icons/icon-512.png','/icons/maskable-512.png','/icons/apple-touch-icon.png','/icons/manchat-logo.png']);
function mcStaticRequest(request){
  const url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin||url.search||request.headers?.has('Authorization')||request.headers?.has('Range')) return false;
  if(mcPublicIcons.has(url.pathname)) return request.destination==='image';
  return /^\/assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8,}\.(js|css)$/.test(url.pathname) && ['script','style'].includes(request.destination);
}
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(names=>Promise.all(names.filter(n=>n.startsWith('manchat-static-')&&n!==mcStaticCache).map(n=>caches.delete(n)))));
});
async function mcServeStatic(request){
  // Fetch public assets without credentials. Never cache redirects or private responses.
  let cache;
  try { cache=await caches.open(mcStaticCache); const hit=await cache.match(request); if(hit && !mcPublicIcons.has(new URL(request.url).pathname))return hit; } catch { /* ignore */ }
  let response;
  try { response=await fetch(request,{credentials:'omit',redirect:'error'}); } catch(error) { const fallback=await cache?.match(request); if(fallback)return fallback; throw error; }
  const policy=response.headers.get('cache-control')||'';
  const type=response.headers.get('content-type')||'';
  const validType=request.destination==='script'?/javascript|ecmascript/i.test(type):request.destination==='style'?/^text\/css/i.test(type):/^image\//i.test(type);
  if(cache&&response.status===200&&response.type==='basic'&&!response.redirected&&validType&&!/private|no-store|no-cache/i.test(policy)&&!response.headers.get('vary')){
    try { await cache.put(request,response.clone()); const keys=await cache.keys(); for(const key of keys.slice(0,Math.max(0,keys.length-80))) await cache.delete(key); } catch { /* ignore */ }
  }
  return response;
}
// ManChat PWA6 update activation
self.addEventListener('message',event=>{
  if(event.data?.type!=='MANCHAT_ACTIVATE_UPDATE')return;
  const source=event.source;
  if(!source?.url || new URL(source.url).origin!==self.location.origin)return;
  event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate',event=>{event.waitUntil(self.clients.claim());});
