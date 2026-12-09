import { useState, useRef, useEffect, useId } from 'react';
import { verifyAdmin } from '../security/adminAccess.mjs';
import AdminDashboard from './AdminDashboard.jsx';
const API=(import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/,'');
export default function AdminAccess({accountId}) {
  const [status,setStatus]=useState('');
  const [busy,setBusy]=useState(false);
  const [opened,setOpened]=useState(false);
  const dialog=useRef(null), pending=useRef(null), titleId=useId();
  useEffect(()=>()=>{pending.current?.abort();},[]);
  function close(){setOpened(false);pending.current?.abort();pending.current=null;setBusy(false);dialog.current?.close();}
  async function check(open=false){
    if(pending.current)return;
    const controller=new AbortController();pending.current=controller;setBusy(true);setStatus('Checking permission…');
    try{await verifyAdmin({accountId,api:API,signal:controller.signal});if(controller.signal.aborted)return;setStatus('Admin access verified.');if(open&&!dialog.current?.open){dialog.current?.showModal();setOpened(true);}}
    catch(e){if(!controller.signal.aborted){setStatus(e.message);close();}}
    finally{if(pending.current===controller){pending.current=null;setBusy(false);}}
  }
  useEffect(()=>{function changed(e){if(e.key===null||e.key==='token'||e.key==='user'){close();setStatus('Session changed. Check again.');}} window.addEventListener('storage',changed);return()=>window.removeEventListener('storage',changed);},[]);
  return <section aria-label="Admin access"><strong>Admin access (Step 3)</strong><button type="button" disabled={busy||!accountId} onClick={()=>check()}>Check admin access</button><button type="button" disabled={busy||!accountId} onClick={()=>check(true)}>Open Admin Dashboard</button><small role="status" style={{display:'block',overflowWrap:'anywhere'}}>{status}</small><dialog className="mc-admin-dialog" ref={dialog} aria-labelledby={titleId} onClose={()=>{setOpened(false);pending.current?.abort();pending.current=null;setBusy(false);}}><AdminDashboard titleId={titleId} onClose={close} onVerify={()=>check()} busy={busy} status={status} api={API} accountId={accountId} open={opened}/></dialog></section>;
}
