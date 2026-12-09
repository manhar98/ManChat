import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../public/manchat-sw.js',import.meta.url),'utf8');
function setup(windows=[]){const handlers=new Map(), shown=[],opened=[]; const self={location:{origin:'https://example.test'},addEventListener:(e,f)=>handlers.set(e,f),registration:{showNotification:async(...args)=>shown.push(args)},clients:{matchAll:async()=>windows,openWindow:async url=>opened.push(url)}};vm.runInNewContext(source,{self,URL});return {handlers,shown,opened,async fire(name,event={}){let work;handlers.get(name)({...event,waitUntil:p=>work=p});await work;}};}
test('Step 2 payload displays notification',async()=>{const s=setup();await s.fire('push',{data:{json:()=>({title:'ManChat',body:'You have a new notification',type:'group_message',url:'/'})}});assert.equal(s.shown[0][0],'ManChat');assert.equal(s.shown[0][1].data.type,'generic');});
test('missing payload uses fallback',async()=>{const s=setup();await s.fire('push');assert.equal(s.shown[0][1].data.type,'generic');});
test('invalid JSON uses fallback',async()=>{const s=setup();await s.fire('push',{data:{json(){throw Error('bad JSON')}}});assert.equal(s.shown.length,1);});
test('private text and external URLs ignored',async()=>{const s=setup();await s.fire('push',{data:{json:()=>({body:'secret',url:'https://evil.test',type:'bad'})}});assert.equal(s.shown[0][1].body,'You have a new notification');assert.equal(s.shown[0][1].data.type,'generic');});
test('click focuses existing home window',async()=>{let focused=0,closed=0;const s=setup([{url:'https://example.test/',focus:async()=>focused++}]);await s.fire('notificationclick',{notification:{close:()=>closed++}});assert.equal(focused,1);assert.equal(closed,1);assert.equal(s.opened.length,0);});
test('click opens safe home URL',async()=>{const s=setup();await s.fire('notificationclick',{notification:{close(){},data:{url:'https://evil.test'}}});assert.equal(s.opened[0],'https://example.test/');});
test('navigation fallback handler is registered',()=>assert.equal(setup().handlers.has('fetch'),true));
