'use strict';
const {createHash,timingSafeEqual}=require('node:crypto');
const APP='org.manchat.pilot';
function makeGateway({key,eligible,send,now=Date.now}) {
 if(!/^[a-f0-9]{64}$/.test(key||''))throw Error('Invalid pilot pushkey');
 const seen=new Map();let busy=false,last=0;
 const matches=k=>typeof k==='string'&&k.length===64&&timingSafeEqual(Buffer.from(k,'utf8'),Buffer.from(key,'utf8'));
 return async function notify(body){
  const n=body?.notification;
  if(!n||!Array.isArray(n.devices)||n.devices.length>16) return {status:400,body:{error:'Invalid notification'}};
  const rejected=[];let target=false;
  for(const d of n.devices){if(typeof d?.pushkey!=='string'||d.pushkey.length>512)return {status:400,body:{error:'Invalid device'}};if(d.app_id===APP&&/^[a-f0-9]{64}$/.test(d.pushkey)&&matches(d.pushkey))target=true;else rejected.push(d.pushkey);}
  const ok={status:200,body:{rejected}};
  if(!target)return ok;
  if(typeof n.event_id!=='string'||!n.event_id.startsWith('$')||n.event_id.length>512)return ok;
  if(busy)return {status:503,body:{error:'Retry later'}};
  busy=true;
  try{
   if(!await eligible()){rejected.push(key);return ok;}
   const t=now(), hash=createHash('sha256').update(n.event_id).digest('hex');
   for(const [h,expires] of seen)if(expires<=t)seen.delete(h);
   if(seen.has(hash))return ok;
   if((last&&t-last<3000)||seen.size>=4096)return {status:503,body:{error:'Retry later'}};
   last=t;
   const r=await send();
   if(r.failed||r.skipped)return {status:503,body:{error:'Delivery incomplete'}};
   if(!r.sent){rejected.push(key);return ok;}
   seen.set(hash,t+3600000);return ok;
  }catch{return {status:503,body:{error:'Gateway unavailable'}};}finally{busy=false;}
 };
}
module.exports={makeGateway,APP};
