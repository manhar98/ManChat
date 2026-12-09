const test=require('node:test');const assert=require('node:assert/strict');const {createECDH}=require('node:crypto');
const {createWebPushService}=require('../services/webPushService');
test('provider concurrency bounded across service instances',async()=>{
 const e=createECDH('prime256v1');e.generateKeys();const env={VAPID_SUBJECT:'mailto:test@example.com',VAPID_PUBLIC_KEY:e.getPublicKey().toString('base64url'),VAPID_PRIVATE_KEY:e.getPrivateKey().toString('base64url')};
 let active=0,peak=0;const transport={async sendNotification(){active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,5));active--;}};
 const Subscription={find(){return{select(){return{lean:async()=>[{endpoint:'https://fcm.googleapis.com/fcm/send/test',keys:{auth:'test',p256dh:'test'}}]}}}}};
 const results=await Promise.all(Array.from({length:32},()=>createWebPushService({env,transport,Subscription}).sendToUser('a'.repeat(24),'personal_message')));
 assert.equal(peak,8);assert(results.every(r=>r.sent===1));
});
test('expiration TTL index declared',()=>{const Model=require('../models/PushSubscription');assert(Model.schema.indexes().some(([key,opts])=>key.expirationTime===1&&opts.expireAfterSeconds===0));});
