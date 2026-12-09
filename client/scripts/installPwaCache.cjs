const fs=require('node:fs');
const path=require('node:path');
const marker='// ManChat PWA5 static cache';
const block=`${marker}
const mcStaticCache='manchat-static-v1';
const mcPublicIcons=new Set(['/favicon.svg','/icons/icon-192.png','/icons/icon-512.png','/icons/maskable-512.png','/icons/apple-touch-icon.png','/icons/manchat-logo.png']);
function mcStaticRequest(request){
  const url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin||url.search||request.headers?.has('Authorization')||request.headers?.has('Range')) return false;
  if(mcPublicIcons.has(url.pathname)) return request.destination==='image';
  return /^\\/assets\\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8,}\\.(js|css)$/.test(url.pathname) && ['script','style'].includes(request.destination);
}
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(names=>Promise.all(names.filter(n=>n.startsWith('manchat-static-')&&n!==mcStaticCache).map(n=>caches.delete(n)))));
});
async function mcServeStatic(request){
  // Fetch public assets without credentials. Never cache redirects or private responses.
  let cache;
  try { cache=await caches.open(mcStaticCache); const hit=await cache.match(request); if(hit && !mcPublicIcons.has(new URL(request.url).pathname))return hit; } catch {}
  let response;
  try { response=await fetch(request,{credentials:'omit',redirect:'error'}); } catch(error) { const fallback=await cache?.match(request); if(fallback)return fallback; throw error; }
  const policy=response.headers.get('cache-control')||'';
  const type=response.headers.get('content-type')||'';
  const validType=request.destination==='script'?/javascript|ecmascript/i.test(type):request.destination==='style'?/^text\\/css/i.test(type):/^image\\//i.test(type);
  if(cache&&response.status===200&&response.type==='basic'&&!response.redirected&&validType&&!/private|no-store|no-cache/i.test(policy)&&!response.headers.get('vary')){
    try { await cache.put(request,response.clone()); const keys=await cache.keys(); for(const key of keys.slice(0,Math.max(0,keys.length-80))) await cache.delete(key); } catch {}
  }
  return response;
}
`;
function plan(worker){
 if(worker.includes(marker))return worker;
 if(!worker.includes('// ManChat PWA4 offline fallback')||!worker.includes("addEventListener('push'")||!worker.includes("addEventListener('notificationclick'"))throw Error('Expected Step 4 worker; no changes made.');
 const anchor='  const request = event.request;\n  const url = new URL(request.url);';
 if(worker.split(anchor).length!==2)throw Error('Unexpected fetch handler; merge manually.');
 return worker.replace(anchor,'  const request = event.request;\n  if (mcStaticRequest(request)) { event.respondWith(mcServeStatic(request)); return; }\n  const url = new URL(request.url);').trimEnd()+'\n'+block;
}
if(require.main===module){const file=path.join(__dirname,'../public/manchat-sw.js');const old=fs.readFileSync(file,'utf8');const next=plan(old);if(next!==old){if(!fs.existsSync(file+'.pwa5.bak'))fs.copyFileSync(file,file+'.pwa5.bak');fs.writeFileSync(file,next);}console.log('PWA static caching installed. Backup saved.');}
module.exports={plan};
