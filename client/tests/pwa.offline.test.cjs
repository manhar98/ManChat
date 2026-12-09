const test=require('node:test'), assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {plan}=require('../scripts/installPwaOffline.cjs');
const source=fs.readFileSync(path.join(__dirname,'../public/manchat-sw.js'),'utf8');
function setup(fail=false,stored=true){const handlers={}, cached={offline:true}, online={online:true};const cache={add:async()=>{},match:async()=>stored?cached:undefined};vm.runInNewContext(source,{self:{location:{origin:'https://example.test'},addEventListener:(n,f)=>handlers[n]=f},URL,Request,Response,caches:{open:async()=>cache},fetch:async()=>{if(fail)throw Error('offline');return online;}});return {handlers,cached,online,fire(overrides={}){let result;handlers.fetch({request:{url:'https://example.test/',mode:'navigate',method:'GET',...overrides},respondWith:p=>result=p});return result;}};}
test('push handlers preserved',()=>{const s=setup();assert.ok(s.handlers.push&&s.handlers.notificationclick);});
test('online navigation uses network',async()=>{const s=setup();assert.equal(await s.fire(),s.online);});
test('offline navigation uses public fallback',async()=>{const s=setup(true);assert.equal(await s.fire(),s.cached);});
test('missing fallback returns 503',async()=>{const s=setup(true,false);assert.equal((await s.fire()).status,503);});
test('API, assets, POST, external requests untouched',()=>{const s=setup();for(const r of [{url:'https://example.test/api/messages'},{mode:'cors'},{method:'POST'},{url:'https://other.test/'}])assert.equal(s.fire(r),undefined);});
test('install is idempotent',()=>{const input=[source,"import './utils/offlineStatus.js';","test('navigation fallback handler is registered',()=>assert.equal(setup().handlers.has('fetch'),true));"];assert.deepEqual(plan(...input),input);});
test('offline page has retry link',()=>assert.match(fs.readFileSync(path.join(__dirname,'../public/offline.html'),'utf8'),/href="\/">Try Again/));
