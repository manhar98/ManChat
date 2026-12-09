/* eslint-disable react-refresh/only-export-components */
import {useState,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {openDevice,revokeDevice,SESSION_KEY} from './deviceSession.mjs';
function Lab(){
 const [user,U]=useState('alice'),[password,P]=useState(''),[status,S]=useState('Not connected'),[busy,B]=useState(false),[info,I]=useState(null);const active=useRef(null),release=useRef(null);
 async function connect(resume){B(true);try{
  if(!navigator.locks)throw Error('Web Locks unavailable');
  // Exclusive across tabs on this origin, held for the entire active session.
  await new Promise((resolve,reject)=>{navigator.locks.request('manchat-matrix-device-lab',{ifAvailable:true},async lock=>{if(!lock){reject(Error('Close the other device lab tab'));return;}await new Promise(r=>{release.current=r;resolve();});}).catch(reject);});
  const {createClient}=await import('matrix-js-sdk');const d=await openDevice({createClient,storage:sessionStorage,username:user,password,resume});active.current=d.client;I({userId:d.userId,deviceId:d.deviceId,fingerprint:d.fingerprint});S('Crypto initialized; sync started. Device is NOT verified.');
 }catch{release.current?.();release.current=null;S('Connection failed. Check SDK, Synapse, credentials, or changed device key. Do not clear IndexedDB; revoke failed devices manually if necessary.');}finally{P('');B(false);}}
 async function revoke(){B(true);try{await revokeDevice(active.current,sessionStorage);active.current=null;I(null);release.current?.();release.current=null;S('Device revoked. Local crypto database may remain.');}catch{S('Revocation failed; retry before closing.');}finally{B(false);}}
 return <main style={{maxWidth:650,margin:'40px auto',padding:20,fontFamily:'system-ui'}}><h1>ManChat Matrix Device Lab</h1><p>Local test only. No live chats or verified trust.</p><form onSubmit={e=>{e.preventDefault();connect(false)}}><label>Test account <select value={user} disabled={busy||!!info} onChange={e=>U(e.target.value)}><option>alice</option><option>bob</option></select></label><p><label>Password <input type="password" value={password} onChange={e=>P(e.target.value)} disabled={busy||!!info} required/></label></p><button disabled={busy||!!info||!password||!!sessionStorage.getItem(SESSION_KEY)}>Create device</button></form><p><button disabled={busy||!!info||!sessionStorage.getItem(SESSION_KEY)} onClick={()=>connect(true)}>Resume device after reload</button></p><p role="status">{status}</p>{info&&<section><p>User: {info.userId}</p><p>Device: {info.deviceId}</p><p style={{overflowWrap:'anywhere'}}>Ed25519 fingerprint: {info.fingerprint}</p><p>Trust: Unverified</p><button disabled={busy} onClick={revoke}>Revoke test device</button></section>}<p>Use one lab tab per browser profile. Reload the same tab to resume. Closing it loses the session token; revoke abandoned devices in Matrix separately.</p></main>;
}
createRoot(document.getElementById('root')).render(<Lab/>);
