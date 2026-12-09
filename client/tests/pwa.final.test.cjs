const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const worker=read('public/manchat-sw.js');
function setup(){const handlers=new Map(); const self={location:{origin:'https://manchat.example'},addEventListener(n,f){handlers.set(n,[...(handlers.get(n)||[]),f]);}};const ctx=vm.createContext({self,URL});vm.runInContext(worker,ctx);return {handlers,eligible:r=>vm.runInContext('mcStaticRequest',ctx)(r)};}
const request=(url,destination='script',method='GET',headers={})=>({url,method,destination,headers:new Headers(headers)});
const base='https://manchat.example';
test('one fetch handler and one push handler',()=>{const {handlers}=setup();for(const n of ['fetch','push','notificationclick','message','install'])assert.equal(handlers.get(n)?.length,1,n);});
test('production assets eligible',()=>{const {eligible}=setup();assert.ok(eligible(request(base+'/assets/index-AbCd1234.js')));assert.ok(eligible(request(base+'/assets/index-AbCd1234.css','style')));});
test('development and private paths excluded',()=>{const {eligible}=setup();for(const p of ['/src/main.jsx','/@vite/client','/api/messages','/uploads/avatar.png','/socket.io/','/assets/plain.js'])assert.equal(eligible(request(base+p)),false,p);});
test('authenticated and partial requests excluded',()=>{const {eligible}=setup();for(const h of [{Authorization:'Bearer dummy'},{Range:'bytes=0-4'}])assert.equal(eligible(request(base+'/assets/index-AbCd1234.js','script','GET',h)),false);});
test('query, foreign origin and POST excluded',()=>{const {eligible}=setup();assert.equal(eligible(request(base+'/assets/index-AbCd1234.js?token=dummy')),false);assert.equal(eligible(request('https://other.example/assets/index-AbCd1234.js')),false);assert.equal(eligible(request(base+'/assets/index-AbCd1234.js','script','POST')),false);});
test('icon caching restricted to image requests',()=>{const {eligible}=setup();assert.equal(eligible(request(base+'/icons/icon-512.png','image')),true);assert.equal(eligible(request(base+'/icons/icon-512.png','script')),false);});
test('offline page has safe retry and no remote scripts',()=>{const html=read('public/offline.html');assert.match(html,/href="\/"/);assert.doesNotMatch(html,/<script\b[^>]*\bsrc\s*=|https?:\/\//i);assert.equal((html.match(/<script>/g)||[]).length,1);assert.match(html,/manchat\.theme\.v1/);});
test('worker registration retains root scope and single worker guard',()=>{const source=read('src/utils/registerPushWorker.js');assert.match(source,/register\('\/manchat-sw\.js',\s*\{scope:'\/'\}\)/);assert.match(source,/worker\.scriptURL\s*!==\s*expected/);});
