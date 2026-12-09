const test = require('node:test');
const assert = require('node:assert/strict');
const {createPersonalNotifier} = require('../services/personalMessageNotification');
const sender='a'.repeat(24), receiver='b'.repeat(24), _id='c'.repeat(24);
function setup(change=()=>{}) {
 const users=[{_id:sender},{_id:receiver}]; change(users);
 const records=[], pushes=[];
 const notify=createPersonalNotifier({User:{find:()=>({select:()=>({lean:async()=>users})})},Notification:{init:async()=>{},create:async row=>{if(records.some(r=>r.eventKey===row.eventKey))throw Object.assign(new Error(),{code:11000});records.push(row);}},getPush:()=>({sendToUser:async(...args)=>{pushes.push(args);return {sent:1};}}),now:()=>1000});
 return {notify,records,pushes};
}
const msg={sender,receiver,_id,text:'secret'};
test('receiver only, metadata only',async()=>{const s=setup();await s.notify(msg);assert.deepEqual(s.pushes,[[receiver,'personal_message']]);assert.equal(s.records[0].eventKey,'personal_message:'+_id);assert.equal(s.records[0].text,undefined);});
test('duplicate',async()=>{const s=setup();await s.notify(msg);assert.equal(await s.notify(msg),'duplicate');assert.equal(s.pushes.length,1);});
test('sender blocks receiver',async()=>{const s=setup(u=>u[0].blockedUsers=[{user:receiver}]);assert.equal(await s.notify(msg),'blocked');assert.equal(s.records.length,0);});
test('receiver blocks sender',async()=>{const s=setup(u=>u[1].blockedUsers=[{user:sender}]);assert.equal(await s.notify(msg),'blocked');});
test('permanent mute',async()=>{const s=setup(u=>u[1].mutedChats=[{user:sender,isPermanent:true}]);assert.equal(await s.notify(msg),'muted');});
test('temporary mute',async()=>{const s=setup(u=>u[1].mutedChats=[{user:sender,mutedUntil:new Date(2000)}]);assert.equal(await s.notify(msg),'muted');});
test('expired mute',async()=>{const s=setup(u=>u[1].mutedChats=[{user:sender,mutedUntil:new Date(500)}]);await s.notify(msg);assert.equal(s.pushes.length,1);});
test('self and invalid ids',async()=>{const s=setup();assert.equal(await s.notify({...msg,receiver:sender}),'invalid');assert.equal(await s.notify({...msg,_id:'x'}),'invalid');});
test('missing user',async()=>{const s=setup(u=>u.pop());assert.equal(await s.notify(msg),'blocked');});
