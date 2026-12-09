import {useState} from 'react';
import {registerDirectoryKey} from '../security/publicKeyDirectory.mjs';
const api=(import.meta.env.VITE_API_URL||'http://localhost:5000').replace(/\/$/,'');
export default function EncryptionDirectory({accountId}){
 const [busy,setBusy]=useState(false),[status,setStatus]=useState('');
 async function run(){setBusy(true);setStatus('Registering public key…');try{const fingerprint=await registerDirectoryKey(accountId,api);setStatus('Public key registered: '+fingerprint);}catch(e){setStatus(e.message);}finally{setBusy(false);}}
 return <section aria-label="Experimental key directory"><strong>Encryption setup (Step 2)</strong><p>Experimental public key registration only. Messages are not end-to-end encrypted.</p><button type="button" disabled={busy||!accountId} onClick={run}>Register device public key</button><small role="status" style={{overflowWrap:'anywhere'}}>{status}</small></section>;
}
