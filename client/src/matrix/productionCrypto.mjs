import {LOCAL_MATRIX_ORIGIN,LOCAL_SERVER_NAME,isMatrixUser} from './matrixEndpoint.mjs';
export const BASE=LOCAL_MATRIX_ORIGIN;
export const SERVER_NAME=LOCAL_SERVER_NAME;
export const KEY='manchat.actual.matrix.v1';
export function checkIdentity(link,session,who){
 if(!isMatrixUser(link,SERVER_NAME)||session?.userId!==link||who?.user_id!==link||!session.deviceId||who.device_id!==session.deviceId||who.is_guest===true||!session.accessToken)throw Error('Matrix identity mismatch');
}
export function prefix(account,s){return 'manchat-actual-'+encodeURIComponent(account)+'-'+encodeURIComponent(s.userId)+'-'+encodeURIComponent(s.deviceId);}
export async function linkedAccount(api,token,fetcher=fetch){if(!token)throw Error('ManChat login required');const r=await fetcher(api+'/api/matrix-account',{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});const d=await r.json();if(!r.ok||!d.success||typeof d.matrixUserId!=='string')throw Error('Link Matrix account first');return d.matrixUserId;}
export function makeManager({createClient,strictMode,storage,locks,identity,getLink,secure,watchMs=0}){
 let active=null,busy=false,release=null,timer=null,checking=false;
 function stopWatch(){if(timer!==null){clearInterval(timer);timer=null;}}
 function suspend(a){if(active!==a)return;active=null;stopWatch();try{a.client.stopClient();}finally{release?.();release=null;}}
 async function revalidate(){const a=active;if(!a||checking)return;checking=true;try{const current=identity();if(current.account!==a.account||current.token!==a.token)throw Error('Session changed');const link=await getLink(a.token);if(link!==a.userId||identity().token!==a.token||identity().account!==a.account)throw Error('Session unavailable');}catch{ suspend(a); }finally{checking=false;}}

 async function open(password,resume=false){
 if(busy||active)throw Error('Disconnect current session first');if(!secure()||!locks)throw Error('Local secure browser with Web Locks required');busy=true;
 let c,s,created=false,unlock;try{
 const current=identity();if(!current.account||!current.token)throw Error('ManChat login required');
 await new Promise((resolve,reject)=>{locks.request('manchat-matrix-device-lab',{ifAvailable:true},async lock=>{if(!lock){reject(Error('Close other Matrix tabs first'));return;}await new Promise(r=>{unlock=r;resolve();});}).catch(reject);});
 const link=await getLink(current.token);const old=storage.getItem(KEY);
 if(resume){s=JSON.parse(old||'null');if(!s||s.account!==current.account||s.userId!==link||!s.fingerprint)throw Error('No matching saved session');}
 else {if(old)throw Error('Resume or revoke saved session first');if(!password)throw Error('Matrix password required');const r=await createClient({baseUrl:BASE}).loginRequest({type:'m.login.password',identifier:{type:'m.id.user',user:link},password,initial_device_display_name:'ManChat linked device'});s={account:current.account,userId:r.user_id,deviceId:r.device_id,accessToken:r.access_token};created=true;}
 c=createClient({baseUrl:BASE,userId:s.userId,deviceId:s.deviceId,accessToken:s.accessToken});checkIdentity(link,s,await c.whoami());
 await c.initRustCrypto({useIndexedDB:true,cryptoDatabasePrefix:prefix(current.account,s)});const crypto=c.getCrypto();if(!crypto||typeof crypto.setDeviceIsolationMode!=='function'||!strictMode)throw Error('SDK signed-device isolation unavailable');crypto.setDeviceIsolationMode(strictMode());
 const fingerprint=(await crypto.getOwnDeviceKeys()).ed25519;if(!fingerprint||(resume&&fingerprint!==s.fingerprint))throw Error('Device fingerprint mismatch');
 if(identity().token!==current.token||identity().account!==current.account)throw Error('ManChat session changed');
 storage.setItem(KEY,JSON.stringify({...s,fingerprint}));await c.startClient({initialSyncLimit:10});
 if(identity().token!==current.token||identity().account!==current.account)throw Error('ManChat session changed');
 if(await getLink(current.token)!==link||identity().token!==current.token||identity().account!==current.account)throw Error('Account mapping changed');
 active={client:c,account:current.account,token:current.token,userId:link,deviceId:s.deviceId,fingerprint};release=unlock;if(watchMs>0)timer=setInterval(()=>{void revalidate();},watchMs);return info();
 }catch(e){if(c){try{c.stopClient();}catch{}if(created){try{await c.logout();storage.removeItem(KEY);}catch{ /* revoke manually */ }}}unlock?.();throw e;}finally{busy=false;}}
 function info(){if(!active)return null;const {userId,deviceId,fingerprint,client}=active;return {userId,deviceId,fingerprint,sync:client.getSyncState()};}
 function client(){const a=active;if(a&&(identity().token!==a.token||identity().account!==a.account))suspend(a);if(!active)throw Error('Matrix session not active for current account');return active.client;}
 async function close(){if(busy)throw Error('Wait for Matrix connection operation to finish');busy=true;stopWatch();const a=active;active=null;try{if(a){a.client.stopClient();await a.client.logout();}else{const raw=storage.getItem(KEY);if(raw){const s=JSON.parse(raw);if(s.account!==identity().account)throw Error('Saved session belongs to another account');await createClient({baseUrl:BASE,userId:s.userId,deviceId:s.deviceId,accessToken:s.accessToken}).logout();}}storage.removeItem(KEY);}finally{release?.();release=null;busy=false;}}
 return {open,info,client,close,revalidate};
}
export async function devices(client,user){if(!isMatrixUser(user,SERVER_NAME))throw Error('Local Matrix user required');const map=(await client.getCrypto().getUserDeviceInfo([user],true)).get(user);return Array.from(map||[],([id,d])=>({id,fingerprint:d.getFingerprint()})).filter(d=>d.fingerprint);}
export async function verify(client,user,id,fingerprint){const d=(await devices(client,user)).find(x=>x.id===id);if(!d||!fingerprint||d.fingerprint!==fingerprint.trim())throw Error('Fingerprint mismatch');await client.getCrypto().setDeviceVerified(user,id,true);}
