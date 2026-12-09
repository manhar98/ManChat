import {useState} from 'react';
import {checkLocalDevice} from '../security/deviceKey.mjs';
export default function EncryptionReadiness({accountId}){
  const [status,setStatus]=useState('');
  const [busy,setBusy]=useState(false);
  async function run(){
    setBusy(true);setStatus('Checking local device…');
    try{await checkLocalDevice(accountId);setStatus('Local key check passed. Messages are NOT end-to-end encrypted yet.');}
    catch{setStatus('Local key check failed. Use HTTPS or localhost and allow browser storage.');}
    finally{setBusy(false);}
  }
  return <section aria-label="Encryption readiness"><strong>Encryption setup (Step 1)</strong><p>Local device key check only. Existing messages are not end-to-end encrypted.</p><button type="button" disabled={busy||!accountId} onClick={run}>Check device security setup</button><small role="status">{status}</small></section>;
}
