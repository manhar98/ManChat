const fs=require('node:fs'); const path=require('node:path');
const root=path.resolve(__dirname,'..');
const marker='// ManChat PWA4 offline fallback';
const block=`
${marker}
const mcOfflineCache = 'manchat-offline-v1';
self.addEventListener('install', event => {
  event.waitUntil(caches.open(mcOfflineCache).then(cache => cache.add(new Request('/offline.html', {cache:'reload'}))));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || request.mode !== 'navigate' || url.origin !== self.location.origin || url.pathname !== '/') return;
  event.respondWith(fetch(request).catch(async () => {
    const cache = await caches.open(mcOfflineCache);
    return (await cache.match('/offline.html')) || new Response('ManChat is offline. Try again when connected.', {status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
  }));
});
`;
function plan(worker, main, tests) {
  if (!worker.includes("addEventListener('push'") || !worker.includes("addEventListener('notificationclick'")) throw Error('Expected existing push handlers; no changes made.');
  if (!worker.includes(marker) && /addEventListener\s*\(\s*['"]fetch['"]/.test(worker)) throw Error('Existing fetch handler found; merge manually.');
  const line="import './utils/offlineStatus.js';";
  const oldTest="test('no fetch interception',()=>assert.equal(setup().handlers.has('fetch'),false));";
  const newTest="test('navigation fallback handler is registered',()=>assert.equal(setup().handlers.has('fetch'),true));";
  if (!tests.includes(oldTest) && !tests.includes(newTest)) throw Error('Unexpected old worker test; merge manually.');
  return [worker.includes(marker)?worker:worker.trimEnd()+'\n'+block,main.includes(line)?main:main.trimEnd()+'\n'+line+'\n',tests.replace(oldTest,newTest)];
}
function install(){const files=['public/manchat-sw.js','src/main.jsx','tests/push.worker.test.mjs'].map(x=>path.join(root,x)); for(const x of ['public/offline.html','src/utils/offlineStatus.js']) if(!fs.existsSync(path.join(root,x))) throw Error('Missing '+x); const old=files.map(f=>fs.readFileSync(f,'utf8'));const next=plan(...old);files.forEach((f,i)=>{if(old[i]!==next[i]&&!fs.existsSync(f+'.pwa4.bak'))fs.copyFileSync(f,f+'.pwa4.bak');});files.forEach((f,i)=>{if(old[i]!==next[i])fs.writeFileSync(f,next[i]);}); console.log('PWA offline installed. Backups saved.');}
if(require.main===module)install(); module.exports={plan};
