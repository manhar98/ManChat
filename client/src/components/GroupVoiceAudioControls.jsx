import { useEffect, useState } from 'react';
import './GroupVoiceAudioControls.css';

export default function GroupVoiceAudioControls({ controls, state }) {
  const [devices, setDevices] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { let alive = true; const refresh = () => controls.listDevices().then(d => {if(alive) setDevices(d);}).catch(e => {if(alive) setError(e.message);}); refresh(); const media = navigator.mediaDevices; media?.addEventListener?.('devicechange',refresh); return () => {alive=false; media?.removeEventListener?.('devicechange',refresh);}; }, [controls]);
  async function run(action) { setBusy(true); setError(''); try { await action(); setDevices(await controls.listDevices()); } catch(e) {setError(e.message);} finally {setBusy(false);} }
  return <section className="gv8-controls" aria-label="Group call audio controls">
    <div className="gv8-buttons">
      <button type="button" aria-pressed={state.muted} onClick={()=>controls.setMuted(!state.muted)}>{state.muted?'🎙 Unmute':'🎙 Mute'}</button>
      <button type="button" aria-pressed={state.speakerMuted} onClick={()=>controls.setSpeakerMuted(!state.speakerMuted)}>{state.speakerMuted?'🔈 Audio on':'🔇 Audio off'}</button>
    </div>
    <details className="gv11-devices"><summary>Audio devices</summary><label>Microphone <select defaultValue="" disabled={busy||state.switching} onChange={e=>{const select=e.currentTarget; const id=select.value; select.value=''; run(()=>controls.switchMicrophone(id));}}><option value="" disabled>Choose microphone</option><option value="default">System default</option>{devices.filter(d=>d.kind==='audioinput'&&d.deviceId&&d.deviceId!=='default').map((d,i)=><option key={d.deviceId} value={d.deviceId}>{d.label||`Microphone ${i+1}`}</option>)}</select></label>
    <label>Audio output <select value={state.outputId} disabled={busy} onChange={e=>{const id=e.target.value;run(()=>controls.setOutput(id));}}><option value="">System default</option>{devices.filter(d=>d.kind==='audiooutput'&&d.deviceId&&d.deviceId!=='default').map((d,i)=><option key={d.deviceId} value={d.deviceId}>{d.label||`Output ${i+1}`}</option>)}</select></label>
    {typeof navigator.mediaDevices?.selectAudioOutput==='function' && <button type="button" disabled={busy} onClick={()=>run(()=>controls.selectOutput())}>Choose speaker / headphones</button>}
    </details>{error&&<p role="alert">{error}</p>}
  </section>;
}
