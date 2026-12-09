'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const {makeGateway,APP}=require('../services/matrixPushGateway');
const key='a'.repeat(64);const msg=(k=key,id='$event')=>({notification:{event_id:id,devices:[{app_id:APP,pushkey:k}],content:{body:'private'}}});
function setup(active=true,result={sent:1,failed:0,skipped:0}){let calls=0,t=10000;return {notify:makeGateway({key,eligible:async()=>active,send:async()=>{calls++;return result;},now:()=>t}),calls:()=>calls,advance:()=>t+=4000};}
test('valid capability sends generic notification only',async()=>{const s=setup();assert.deepEqual(await s.notify(msg()),{status:200,body:{rejected:[]}});assert.equal(s.calls(),1);});
test('wrong capability rejected',async()=>{const s=setup();assert.deepEqual((await s.notify(msg('b'.repeat(64)))).body.rejected,['b'.repeat(64)]);assert.equal(s.calls(),0);});
test('revoked account rejected',async()=>{const s=setup(false);assert.deepEqual((await s.notify(msg())).body.rejected,[key]);assert.equal(s.calls(),0);});
test('duplicates suppressed',async()=>{const s=setup();await s.notify(msg());await s.notify(msg());assert.equal(s.calls(),1);});
test('count-only update does not send',async()=>{const s=setup();await s.notify(msg(key,null));assert.equal(s.calls(),0);});
test('malformed input rejected',async()=>{assert.equal((await setup().notify({})).status,400);});
test('rate limit and retry',async()=>{const s=setup();await s.notify(msg());assert.equal((await s.notify(msg(key,'$other'))).status,503);s.advance();assert.equal((await s.notify(msg(key,'$other'))).status,200);});
test('provider failure retryable',async()=>{assert.equal((await setup(true,{sent:0,failed:1}).notify(msg())).status,503);});
test('missing subscriptions rejected',async()=>{assert.deepEqual((await setup(true,{sent:0,failed:0}).notify(msg())).body.rejected,[key]);});
