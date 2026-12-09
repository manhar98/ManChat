'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {createMissedNotifier}=require('../services/missedCallNotification');
const {patch,specs}=require('../scripts/installMissedNotification');
const sender='a'.repeat(24),recipient='b'.repeat(24),callId='c'.repeat(24),group='d'.repeat(24);
function setup({blocked=false,member=true,duplicate=false,ring=()=>true}={}){
 const records=[],sends=[];
 const notify=createMissedNotifier({User:{find:()=>({select:()=>({lean:async()=>[{_id:sender},{_id:recipient,blockedUsers:blocked?[{user:sender}]:[]}]})})},Group:{exists:async()=>member},Notification:{init:async()=>{},create:async r=>{if(duplicate)throw Object.assign(new Error(),{code:11000});records.push(r);}},getPush:()=>({sendToUser:async(...args)=>sends.push(args)})});
 return {notify,records,sends,data:{sender,recipient,callId,isMissed:ring}};
}
test('personal missed receiver only',async()=>{const s=setup();assert.equal(await s.notify(s.data),'processed');assert.deepEqual(s.sends,[[recipient,'missed_call']]);assert.equal(s.records[0].eventKey,`missed_call:personal:${callId}`);});
test('group missed metadata',async()=>{const s=setup();await s.notify({...s.data,group});assert.equal(s.records[0].group,group);assert.deepEqual(s.sends,[[recipient,'missed_call']]);});
test('blocked receiver skips',async()=>{const s=setup({blocked:true});assert.equal(await s.notify(s.data),'skipped');assert.equal(s.sends.length,0);});
test('removed group member skips',async()=>{const s=setup({member:false});assert.equal(await s.notify({...s.data,group}),'skipped');});
test('duplicate skips push',async()=>{const s=setup({duplicate:true});assert.equal(await s.notify(s.data),'duplicate');assert.equal(s.sends.length,0);});
test('non-missed call skips',async()=>{const s=setup({ring:()=>false});assert.equal(await s.notify(s.data),'skipped');});
test('self call skips',async()=>{const s=setup();assert.equal(await s.notify({...s.data,recipient:sender}),'skipped');});
test('invalid ID skips',async()=>{const s=setup();assert.equal(await s.notify({...s.data,callId:'bad'}),'skipped');});
test('patch is idempotent and refuses unknown code',()=>{for(const [,a,h] of specs){const out=patch(a,a,h);assert.equal(patch(out,a,h),out);assert.throws(()=>patch('other',a,h));}});
