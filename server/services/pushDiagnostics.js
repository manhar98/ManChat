'use strict';
const { allowedEndpoint, readConfig, payloadFor } = require('./webPushService');
function createDiagnostics({Subscription, transport, env=process.env, now=Date.now}={}) {
  const recent=new Map();
  return async function run(user,endpoint,send=false) {
    if(!/^[a-f0-9]{24}$/i.test(String(user)) || typeof endpoint!=='string' || !allowedEndpoint(endpoint)) return {status:400,message:'Invalid subscription'};
    user=String(user);
    let config;
    try {config=readConfig(env);} catch {return {status:503,message:'Push configuration unavailable'};}
    if(send){
      const time=now();
      for(const [id,until] of recent) if(until<=time)recent.delete(id);
      if(recent.has(user)||recent.size>=10000)return {status:429,message:'Wait 30 seconds before another test'};
      recent.set(user,time+30000);
    }
    const row=await Subscription.findOne({user,endpoint}).select('+endpoint +keys').lean();
    if(!row)return {status:404,message:'Enable notifications on this account first'};
    const remove=()=>Subscription.deleteOne({_id:row._id,user,endpoint,updatedAt:row.updatedAt});
    if(row.expirationTime && +new Date(row.expirationTime)<=now()){await remove();return {status:410,message:'Subscription expired; enable notifications again'};}
    if(!row.keys?.p256dh||!row.keys?.auth)return {status:409,message:'Subscription keys missing; disable and enable again'};
    if(!send)return {status:200,message:'Current browser subscription is saved'};
    try {
      await transport.sendNotification({endpoint,keys:{p256dh:row.keys.p256dh,auth:row.keys.auth}},payloadFor('personal_message'),{TTL:60,timeout:10000,vapidDetails:config});
      return {status:200,message:'Push provider accepted test; check system notifications'};
    }catch(e){
      if(e.statusCode===404||e.statusCode===410){await remove();return {status:410,message:'Subscription expired; disable and enable again'};}
      return {status:502,message:'Push provider rejected test; check configuration and network'};
    }
  };
}
module.exports={createDiagnostics};
