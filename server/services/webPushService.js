'use strict';
const { createECDH, timingSafeEqual } = require('node:crypto');
// Only known browser push providers: do not send to arbitrary user-supplied URLs.
function allowedEndpoint(value) {
  try {
    const u = new URL(value); const h = u.hostname;
    return value.length <= 4096 && u.protocol === 'https:' && !u.username && !u.password && !u.hash && !u.port && (
      h === 'fcm.googleapis.com' || h === 'updates.push.services.mozilla.com' ||
      h === 'web.push.apple.com' || h.endsWith('.push.apple.com') || h.endsWith('.notify.windows.com'));
  } catch { return false; }
}
function readConfig(env) {
  const subject = env.VAPID_SUBJECT, publicKey = env.VAPID_PUBLIC_KEY, privateKey = env.VAPID_PRIVATE_KEY;
  if (!/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subject || '')) throw new Error('Set VAPID_SUBJECT to a valid mailto address');
  const decode = (v,n) => { if (!/^[A-Za-z0-9_-]+$/.test(v || '')) throw new Error('Invalid VAPID key'); const b=Buffer.from(v,'base64url'); if(b.length!==n || b.toString('base64url')!==v) throw new Error('Invalid VAPID key'); return b; };
  const pub=decode(publicKey,65), priv=decode(privateKey,32);
  const ecdh=createECDH('prime256v1'); ecdh.setPrivateKey(priv);
  if (!timingSafeEqual(pub,ecdh.getPublicKey())) throw new Error('VAPID key pair mismatch');
  return {subject,publicKey,privateKey};
}
const types = new Set(['personal_message','group_message','voice_call','video_call','group_voice_call','group_video_call','missed_call','encrypted_message']);
function payloadFor(type) {
  if(!types.has(type)) throw new Error('Invalid notification type');
  // No message text, sender name, tokens or private IDs in lock-screen payloads.
  return JSON.stringify({title:'ManChat',body:'You have a new notification',type:'generic',url:'/'});
}
  // Limit concurrent provider calls per process, across all users.
  let active=0; const queue=[];
  async function limited(fn) {
    if(active>=8) { if(queue.length>=256) throw new Error("Push queue full"); await new Promise(resolve=>queue.push(resolve)); } else active++;
    try { return await fn(); } finally { const next=queue.shift(); if(next) next(); else active--; }
  }

function createWebPushService({ transport, Subscription, env=process.env, now=Date.now }={}) {
  const config=readConfig(env);
  transport=transport || require('web-push');
  Subscription=Subscription || require('../models/PushSubscription');
  async function sendToUser(userId,type) {
    if(typeof userId !== 'string' || !/^[a-f0-9]{24}$/i.test(userId)) throw new Error('Invalid user ID');
    const payload=payloadFor(type);
    const rows=await Subscription.find({user:userId}).select('+endpoint +keys').lean();
    const result={sent:0,expired:0,failed:0,skipped:0};
    for(const row of rows) {
      // Include the ownership and version in deletion to avoid deleting a refreshed subscription.
      const remove=async()=>{await Subscription.deleteOne({_id:row._id,user:userId,endpoint:row.endpoint,updatedAt:row.updatedAt});result.expired++;};
      if(row.expirationTime && new Date(row.expirationTime).getTime()<=now()){await remove();continue;}
      if(!allowedEndpoint(row.endpoint)||!row.keys?.p256dh||!row.keys?.auth){result.skipped++;continue;}
      try {
        await limited(()=>transport.sendNotification({endpoint:row.endpoint,keys:{p256dh:row.keys.p256dh,auth:row.keys.auth}},payload,{TTL:60,timeout:10000,vapidDetails:config}));
        result.sent++;
      } catch(e) {if(e.statusCode===404||e.statusCode===410) await remove(); else result.failed++;}
    }
    return result;
  }
  return {publicKey:config.publicKey,sendToUser};
}
module.exports={createWebPushService,allowedEndpoint,readConfig,payloadFor};
