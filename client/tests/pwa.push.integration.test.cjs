const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../public/manchat-sw.js'),'utf8');
function setup({windows=[],failFocus=false}={}){
 const handlers=new Map(),shown=[],opened=[],focused=[];let closed=0,claimed=0,skipped=0;
 const self={location:{origin:'https://manchat.example'},addEventListener(n,f){handlers.set(n,[...(handlers.get(n)||[]),f]);},registration:{async showNotification(...args){shown.push(args);}},clients:{async matchAll(){return windows.map(url=>({url,async focus(){if(failFocus)throw Error('focus failed');focused.push(url);}}));},async openWindow(url){opened.push(url);},async claim(){claimed++;}},async skipWaiting(){skipped++;}};
 const caches={async keys(){return [];},async open(){return {async match(){return new Response('offline');}};}};
 vm.runInNewContext(source,{self,caches,URL,Request,Response,fetch:async()=>{throw Error('offline');}});
 async function emit(name,event={}){const tasks=[];let response;for(const f of handlers.get(name)||[])f({...event,waitUntil:p=>tasks.push(p),respondWith:p=>{assert.equal(response,undefined);response=p;}});await Promise.all(tasks);return response;}
 return {emit,shown,opened,focused,click:()=>emit('notificationclick',{notification:{close(){closed++;},data:{url:'https://evil.example'}}}),counts:()=>({closed,claimed,skipped})};
}
for(const type of ['personal_message','group_message','voice_call','video_call','group_voice_call','group_video_call','missed_call'])test(`push ${type} keeps private content hidden`,async()=>{const s=setup();await s.emit('push',{data:{json:()=>({type,body:'secret',title:'private',url:'https://evil.example'})}});assert.equal(s.shown.length,1);assert.equal(s.shown[0][0],'ManChat');assert.equal(s.shown[0][1].body,'You have a new notification');assert.equal(s.shown[0][1].data.type,'generic');assert.equal(s.shown[0][1].data.url,undefined);});
test('malformed push fallback',async()=>{const s=setup();await s.emit('push',{data:{json(){throw Error('bad JSON');}}});assert.equal(s.shown[0][1].data.type,'generic');});
test('notification focuses existing app',async()=>{const s=setup({windows:['https://manchat.example/']});await s.click();assert.equal(s.focused.length,1);assert.equal(s.opened.length,0);assert.equal(s.counts().closed,1);});
test('closed app opens safe root',async()=>{const s=setup();await s.click();assert.deepEqual(s.opened,['https://manchat.example/']);});
test('focus failure opens safe root',async()=>{const s=setup({windows:['https://manchat.example/'],failFocus:true});await s.click();assert.equal(s.opened.length,1);});
test('update activation preserves push handler',async()=>{const s=setup();await s.emit('message',{data:{type:'MANCHAT_ACTIVATE_UPDATE'},source:{url:'https://manchat.example/'}});await s.emit('activate');await s.emit('push');assert.equal(s.counts().skipped,1);assert.equal(s.counts().claimed,1);assert.equal(s.shown.length,1);});
test('foreign update message ignored',async()=>{const s=setup();await s.emit('message',{data:{type:'MANCHAT_ACTIVATE_UPDATE'},source:{url:'https://evil.example/'}});assert.equal(s.counts().skipped,0);});
test('private API and cross-origin requests not intercepted',async()=>{const s=setup();for(const url of ['https://manchat.example/api/messages','https://other.example/assets/index-AbCd1234.js'])assert.equal(await s.emit('fetch',{request:{url,method:'GET',mode:'cors',destination:'script',headers:new Headers()}}),undefined);});
test('offline navigation still works',async()=>{const s=setup();const r=await s.emit('fetch',{request:{url:'https://manchat.example/',method:'GET',mode:'navigate',destination:'document',headers:new Headers()}});assert.equal(await r.text(),'offline');});
