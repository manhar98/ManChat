import MatrixPushPilot from './MatrixPushPilot';
import {useState} from 'react';
import {matrixRecoveryAllowed} from '../utils/matrixRecovery.mjs';
const API=(import.meta.env.VITE_API_URL||'http://localhost:5000').replace(/\/$/,'');
const MATRIX='http://127.0.0.1:8008';
export default function MatrixAccountSettings(){
 const localPilot=window.isSecureContext && ['localhost','127.0.0.1'].includes(location.hostname) && matrixRecoveryAllowed({dev:import.meta.env.DEV,hostname:location.hostname});
 const [username,setUsername]=useState(''),[password,setPassword]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false);
 const [currentPassword,setCurrentPassword]=useState(''),[confirmed,setConfirmed]=useState(false);
 async function request(method,body,path=""){const token=localStorage.getItem('token');if(!token)throw Error('Login again');const r=await fetch(API+'/api/matrix-account'+path,{method,headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store',redirect:'error'});const data=await r.json();if(!r.ok||!data.success)throw Error(data.message||'Request failed');return data;}
 async function run(link){setBusy(true);setStatus('');let token;try{if(link){if(!localPilot)throw Error('Local lab only');const r=await fetch(MATRIX+'/_matrix/client/v3/login',{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',body:JSON.stringify({type:'m.login.password',identifier:{type:'m.id.user',user:username.trim()},password,initial_device_display_name:'ManChat temporary linking'})});if(!r.ok)throw Error('Matrix login failed');token=(await r.json()).access_token;if(!token)throw Error('Missing Matrix session');}const data=await request(link?'POST':'GET',link?{matrixToken:token}:undefined);setStatus(data.matrixUserId?'Linked: '+data.matrixUserId:'Not linked');}catch(e){setStatus(e.message);}finally{setPassword('');if(token){try{const r=await fetch(MATRIX+'/_matrix/client/v3/logout',{method:'POST',headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(5000)});if(!r.ok)setStatus(s=>s+' | Temporary Matrix logout failed; revoke linking device manually.');}catch{setStatus(s=>s+' | Temporary Matrix logout failed; revoke linking device manually.');}}setBusy(false);}}
 async function createAccount(){setBusy(true);setStatus('');try{if(!localPilot)throw Error('Local lab only');const data=await request('POST',{password},'/provision');setStatus((data.created?'Created and linked: ':'Existing link preserved: ')+data.matrixUserId+' | Use your Matrix password in Crypto Settings.');}catch(e){setStatus(e.message);}finally{setPassword('');setBusy(false);}}
 async function logoutEverywhere(){
  if(!localPilot||!confirmed||!currentPassword||busy)return;
  if(!window.confirm('Revoke all Matrix devices and ManChat sessions? Unbacked encrypted history may be lost.'))return;
  setBusy(true);setStatus('');const token=localStorage.getItem('token');
  try{
   if(!token||!window.isSecureContext)throw Error('Secure login required');
   const response=await fetch(API+'/api/auth/logout-all',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({matrixAction:'revoke',matrixConfirmation:'REVOKE_MATRIX_DEVICES',currentPassword}),cache:'no-store',redirect:'error'});
   const data=await response.json();if(!response.ok||!data.success)throw Error(data.message||'Logout failed');
   if(localStorage.getItem('token')===token){
    if(data.matrixStatus==='completed'){
     const raw=sessionStorage.getItem('manchat.actual.matrix.v1');
     try{const saved=JSON.parse(raw||'null'),user=JSON.parse(localStorage.getItem('user')||'null');if(saved&&saved.account===String(user?._id||user?.id||''))sessionStorage.removeItem('manchat.actual.matrix.v1');}catch{/* ignore */}
    }
    localStorage.removeItem('token');localStorage.removeItem('user');
    window.alert(data.matrixStatus==='completed'?'ManChat sessions and listed Matrix devices revoked. Recover keys on next login.':data.matrixStatus==='not_linked'?'ManChat sessions revoked; no Matrix link found.':'ManChat sessions revoked; Matrix result unconfirmed. Contact administrator.');
    location.reload();
   }
  }catch(e){setStatus(e.message+' | If connection failed, verify session status before retrying.');}finally{setCurrentPassword('');setConfirmed(false);setBusy(false);}
 }
 return <section><h3>Matrix account</h3><p>Linking does not encrypt existing chats.</p><button disabled={busy} onClick={()=>run(false)}>Check link</button>{localPilot ? <><input aria-label="Matrix username" value={username} onChange={e=>setUsername(e.target.value)} placeholder="Matrix username" autoComplete="off"/><input aria-label="Matrix password" type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="off"/><button disabled={busy||!username.trim()||!password} onClick={()=>run(true)}>Verify and link</button><p>New user: choose a separate Matrix password (12+ characters, max 72 UTF-8 bytes). Do not reuse your ManChat password.</p><button disabled={busy||password.length<12} onClick={createAccount}>Create and link Matrix account</button><h4>Logout all devices (test accounts only)</h4><p>Save and test your recovery key first. Previously copied keys cannot be erased.</p><input type="password" aria-label="Current ManChat password" value={currentPassword} onChange={e=>setCurrentPassword(e.target.value)} autoComplete="current-password"/><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I tested recovery and accept device revocation</label><button disabled={busy||!confirmed||!currentPassword} onClick={logoutEverywhere}>Revoke Matrix devices and logout all ManChat sessions</button><MatrixPushPilot/></> : <p>Matrix account setup and ManChat-based device revocation are local development features. Hosted Matrix setup is not enabled yet.</p>}<p role="status">{status}</p></section>;
}
