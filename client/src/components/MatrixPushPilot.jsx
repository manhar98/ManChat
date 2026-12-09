import {useState} from 'react';
import {matrixManager} from '../matrix/cryptoClient';
export default function MatrixPushPilot(){
 const [key,setKey]=useState(''),[url,setUrl]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
 async function change(enable){setBusy(true);setStatus('');try{
  if(!/^[a-f0-9]{64}$/.test(key))throw Error('Invalid pilot key');
  const c=matrixManager.client();
  if(enable){const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/_matrix/push/v1/notify'||!confirmed)throw Error('HTTPS gateway and consent required');
   await c.setPusher({kind:'http',app_id:'org.manchat.pilot',app_display_name:'ManChat pilot',device_display_name:'ManChat pilot',pushkey:key,lang:'en',append:false,data:{url:u.href,format:'event_id_only'}});
  }else await c.setPusher({kind:null,app_id:'org.manchat.pilot',pushkey:key});
  setStatus(enable?'Pusher registered; live delivery not yet verified':'Pusher removal requested successfully');
 }catch{setStatus('Pusher operation failed; verify session and gateway settings');}finally{setBusy(false);setKey('');}}
 return <section><h4>Matrix push pilot (test account only)</h4><p>Generic alerts may go to every existing ManChat web push subscription for this test account. Timing and room metadata remain visible to infrastructure.</p><input type="url" value={url} onChange={e=>setUrl(e.target.value)} placeholder="HTTPS gateway URL"/><input type="password" autoComplete="off" value={key} onChange={e=>setKey(e.target.value)} placeholder="Private pilot pushkey"/><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I consent to pilot alerts on all subscribed devices</label><button disabled={busy||!confirmed} onClick={()=>change(true)}>Register pilot pusher</button><button disabled={busy} onClick={()=>change(false)}>Remove pilot pusher</button><p role="status">{status}</p></section>;
}
