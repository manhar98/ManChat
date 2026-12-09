const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');
const marker='// ManChat PWA6 update activation';
const block=`${marker}
self.addEventListener('message',event=>{
  if(event.data?.type!=='MANCHAT_ACTIVATE_UPDATE')return;
  const source=event.source;
  if(!source?.url || new URL(source.url).origin!==self.location.origin)return;
  event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate',event=>{event.waitUntil(self.clients.claim());});
`;
function patchCacheTest(source){
 const old="addEventListener:(n,f)=>handlers[n]=f";
 const next="clients:{claim:async()=>{}},addEventListener:(n,f)=>{const previous=handlers[n];handlers[n]=n==='activate'&&previous?event=>{const tasks=[];const e={...event,waitUntil:p=>tasks.push(p)};previous(e);f(e);event.waitUntil(Promise.all(tasks));}:f;}";
 if(source.includes(next))return source;
 if(source.split(old).length!==2)throw Error('Unexpected cache test; merge manually.');
 return source.replace(old,next);
}
function plan(worker,main){
 if(!worker.includes('// ManChat PWA5 static cache')||!worker.includes('// ManChat PWA4 offline fallback')||!worker.includes("addEventListener('push'")||!worker.includes("addEventListener('notificationclick'"))throw Error('Expected Step 5 worker; no changes made.');
 if(!worker.includes(marker)&&/\bskipWaiting\s*\(/.test(worker))throw Error('Existing update activation; merge manually.');
 const line="import { startPwaUpdate } from './utils/startPwaUpdate.js';";
 const next=worker.includes(marker)?worker:worker.trimEnd()+'\n'+block;
 new vm.Script(next);
 if(!main.includes('registerPushWorker'))throw Error('Expected push registration in main.jsx');
 return [next,main.includes(line)?main:main.trimEnd()+'\n'+line+'\nstartPwaUpdate();\n'];
}
if(require.main===module){const root=path.resolve(__dirname,'..');for(const x of ['src/utils/startPwaUpdate.js','src/utils/pwaUpdate.mjs','src/utils/pwaUpdate.css'])if(!fs.existsSync(path.join(root,x)))throw Error('Missing '+x);const files=['public/manchat-sw.js','src/main.jsx','tests/pwa.cache.test.cjs'].map(x=>path.join(root,x));const old=files.map(f=>fs.readFileSync(f,'utf8'));const next=[...plan(old[0],old[1]),patchCacheTest(old[2])];files.forEach((f,i)=>{if(old[i]!==next[i]&&!fs.existsSync(f+'.pwa6.bak'))fs.copyFileSync(f,f+'.pwa6.bak');});files.forEach((f,i)=>{if(old[i]!==next[i])fs.writeFileSync(f,next[i]);});console.log('PWA update installed. Backups saved.');}
module.exports={plan};
