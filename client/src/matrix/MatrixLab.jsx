/* eslint-disable react-refresh/only-export-components */
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {checkHomeserver,checkCrypto} from './readiness.mjs';
function MatrixLab(){
 const [username,setUsername]=useState('alice'),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[status,setStatus]=useState('Not tested');
 async function run(crypto){setBusy(true);setStatus('Checking...');try{await checkHomeserver();if(crypto){const {createClient}=await import('matrix-js-sdk');await checkCrypto({createClient,username,password});}setStatus(crypto?'PASS: Rust crypto initialized; disposable session logged out.':'PASS: Matrix versions endpoint reachable.');}catch{setStatus('FAILED: Check local Synapse, test credentials, browser console and SDK compatibility. If login succeeded but cleanup failed, remove the disposable device in Matrix.');}finally{setPassword('');setBusy(false);}}
 return <main style={{maxWidth:560,margin:'40px auto',padding:20,fontFamily:'system-ui'}}><h1>ManChat Matrix Lab</h1><p>Local test only. Existing chats are not encrypted by this screen.</p><button disabled={busy} onClick={()=>run(false)}>Check homeserver</button><form onSubmit={e=>{e.preventDefault();run(true)}}><p><label>Test account <select value={username} disabled={busy} onChange={e=>setUsername(e.target.value)}><option>alice</option><option>bob</option></select></label></p><p><label>Matrix test password <input type="password" autoComplete="off" value={password} disabled={busy} onChange={e=>setPassword(e.target.value)} required/></label></p><button disabled={busy||!password}>Test Rust crypto</button></form><p role="status">{status}</p></main>;
}
createRoot(document.getElementById('root')).render(<MatrixLab/>);
