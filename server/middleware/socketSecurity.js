'use strict';
const EVENTS = new Set(['typing','stop_typing','call_capabilities','call_start','call_accept','call_reject','call_end','call_upgrade_request','call_upgrade_response','call_upgrade_cancel','call_upgrade_ready','call_ice_config','call_signal','call_camera_state', ...['group_call','group_video_call'].flatMap(p=>['capabilities','start','accept','rejoin_info','rejoin','reject','leave','end','ice_config','signal'].map(s=>`${p}_${s}`))]);
function bucket(capacity, perSecond, now=Date.now){let tokens=capacity,last=now();return ()=>{const t=now();tokens=Math.min(capacity,tokens+Math.max(0,t-last)*perSecond/1000);last=Math.max(last,t);if(tokens<1)return false;tokens--;return true;};}
function install(socket,{User,allowed,now=Date.now,intervalMs=15000}={}){
 const claims=socket.data.securityClaims;
 const all=bucket(240,120,now), starts=bucket(8,0.5,now), typing=bucket(20,5,now);
 let closed=false,pending=false,timer;
 const stop=()=>{closed=true;clearInterval(timer);};
 const deny=()=>{stop();socket.disconnect(true);};
 const valid=()=>!closed&&socket.connected&&claims&&claims.id===socket.userId&&Number.isSafeInteger(claims.exp)&&claims.exp*1000>now();
 const check=async()=>{if(!valid()){deny();return;}if(pending)return;pending=true;let timeout;try{const user=await Promise.race([User.findById(claims.id).select('_id isBlocked isPhoneVerified sessionVersion').lean(),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('timeout')),5000);})]);if(!valid()||!allowed(user,claims))deny();}catch{deny();}finally{clearTimeout(timeout);pending=false;}};
 socket.once('disconnect',stop);
 socket.use((packet,next)=>{if(!valid()){deny();return next(Error('Socket session invalid'));}const event=packet[0];if(!EVENTS.has(event)||!all()||(event.endsWith('_start')&&!starts())||(['typing','stop_typing'].includes(event)&&!typing())){deny();return next(Error('Socket event rejected'));}next();});
 timer=setInterval(()=>{void check();},intervalMs);timer.unref?.();
 return {check,stop};
}
module.exports={install,bucket,EVENTS};
