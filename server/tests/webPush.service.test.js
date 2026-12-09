const test=require('node:test');const assert=require('node:assert/strict');const {createECDH}=require('node:crypto');
const {createWebPushService,allowedEndpoint,readConfig,payloadFor}=require('../services/webPushService');
const e=createECDH('prime256v1');e.generateKeys();const env={VAPID_SUBJECT:'mailto:test@example.com',VAPID_PUBLIC_KEY:e.getPublicKey().toString('base64url'),VAPID_PRIVATE_KEY:e.getPrivateKey().toString('base64url')};
const user='a'.repeat(24);const row={_id:'1',endpoint:'https://fcm.googleapis.com/fcm/send/test',keys:{auth:'test',p256dh:'test'},updatedAt:new Date()};
function setup(rows=[row],status){const sent=[],deleted=[];const service=createWebPushService({env,Subscription:{find(q){assert.equal(q.user,user);return{select(s){assert.equal(s,'+endpoint +keys');return{lean:async()=>rows};}}},async deleteOne(q){deleted.push(q);}},transport:{async sendNotification(...a){sent.push(a);if(status)throw {statusCode:status};}}});return {service,sent,deleted};}
test('valid VAPID config',()=>assert.equal(readConfig(env).publicKey,env.VAPID_PUBLIC_KEY));
test('missing config rejected',()=>assert.throws(()=>readConfig({})));
test('mismatched key rejected',()=>{const x=createECDH('prime256v1');x.generateKeys();assert.throws(()=>readConfig({...env,VAPID_PRIVATE_KEY:x.getPrivateKey().toString('base64url')}));});
test('endpoint allowlist',()=>{assert(allowedEndpoint(row.endpoint));for(const u of ['http://fcm.googleapis.com/x','https://localhost/x','https://fcm.googleapis.com.evil.com/x','https://user@fcm.googleapis.com/x','https://fcm.googleapis.com:444/x'])assert(!allowedEndpoint(u));});
test('generic private payload',()=>{assert.equal(JSON.parse(payloadFor('personal_message')).url,'/');assert.throws(()=>payloadFor('unknown'));});
test('send to user',async()=>{const s=setup();assert.equal((await s.service.sendToUser(user,'voice_call')).sent,1);assert.equal(s.sent[0][2].TTL,60);});
test('410 removes owned subscription',async()=>{const s=setup([row],410);assert.equal((await s.service.sendToUser(user,'voice_call')).expired,1);assert.equal(s.deleted[0].user,user);});
test('404 removes subscription',async()=>{const s=setup([row],404);assert.equal((await s.service.sendToUser(user,'voice_call')).expired,1);});
test('503 keeps subscription',async()=>{const s=setup([row],503);assert.equal((await s.service.sendToUser(user,'voice_call')).failed,1);assert.equal(s.deleted.length,0);});
test('expired subscription not sent',async()=>{const s=setup([{...row,expirationTime:new Date(0)}]);assert.equal((await s.service.sendToUser(user,'voice_call')).expired,1);assert.equal(s.sent.length,0);});
test('untrusted endpoint skipped',async()=>{const s=setup([{...row,endpoint:'https://localhost/test'}]);assert.equal((await s.service.sendToUser(user,'voice_call')).skipped,1);});
test('invalid user rejected',async()=>{const s=setup();await assert.rejects(s.service.sendToUser('bad','voice_call'));});
