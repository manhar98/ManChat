import {BASE_URL} from './readiness.mjs';
export const SESSION_KEY='manchat.matrix.group.lab.v1';
export function validateSession(s){
 if(!s || !['@alice:manchat.test','@bob:manchat.test','@charlie:manchat.test'].includes(s.userId)||typeof s.deviceId!=='string'||!s.deviceId||typeof s.accessToken!=='string'||!s.accessToken) throw Error('Invalid test session');
 return s;
}
export function databasePrefix(s){validateSession(s);return 'manchat-group-v1-'+encodeURIComponent(s.userId)+'-'+encodeURIComponent(s.deviceId);}
export async function openDevice({createClient,storage,username,password,resume=false,secure=globalThis.isSecureContext}){
 if(!secure) throw Error('Secure context required');
 let s,client;
 if(resume){s=validateSession(JSON.parse(storage.getItem(SESSION_KEY)||'null'));if(typeof s.fingerprint!=='string'||!s.fingerprint)throw Error('Missing stored fingerprint');}
 else {
  if(storage.getItem(SESSION_KEY))throw Error('Resume or revoke existing session first');
  if(!['alice','bob','charlie'].includes(username)||!password)throw Error('Test credentials required');
  const r=await createClient({baseUrl:BASE_URL}).loginRequest({type:'m.login.password',identifier:{type:'m.id.user',user:username},password,initial_device_display_name:'ManChat Group Lab'});
  s=validateSession({userId:r.user_id,deviceId:r.device_id,accessToken:r.access_token});
  if(s.userId!==`@${username}:manchat.test`)throw Error('Unexpected identity');
 }
 client=createClient({baseUrl:BASE_URL,userId:s.userId,deviceId:s.deviceId,accessToken:s.accessToken});
 try{
  const who=await client.whoami();if(who.user_id!==s.userId||who.device_id!==s.deviceId)throw Error('Session identity mismatch');
  await client.initRustCrypto({useIndexedDB:true,cryptoDatabasePrefix:databasePrefix(s)});
  const keys=await client.getCrypto().getOwnDeviceKeys();
  const fingerprint=keys.ed25519;if(typeof fingerprint!=='string'||!fingerprint)throw Error('Missing device key');
  if(resume&&fingerprint!==s.fingerprint)throw Error('Device key changed; do not sync');
  storage.setItem(SESSION_KEY,JSON.stringify({...s,fingerprint}));
  await client.startClient({initialSyncLimit:0});
  return {client,userId:s.userId,deviceId:s.deviceId,fingerprint};
 }catch(e){try{client.stopClient();}finally{if(!resume){try{await client.logout();storage.removeItem(SESSION_KEY);}catch{/* revoke manually if cleanup fails */}}}throw e;}
}
export async function revokeDevice(client,storage){await client.logout();storage.removeItem(SESSION_KEY);client.stopClient();}
