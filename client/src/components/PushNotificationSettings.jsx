import MatrixAccountSettings from "./MatrixAccountSettings.jsx";
import MatrixCryptoSettings from "./MatrixCryptoSettings.jsx";
import EncryptionDirectory from "./EncryptionDirectory.jsx";
import EncryptionReadiness from './EncryptionReadiness.jsx';
import { NavIcon } from "./ManChatNavigation.jsx";
import ThemeSettings from './ThemeSettings.jsx';
import InstallManChat from './InstallManChat.jsx';
import { useState, useEffect, useRef, useId } from 'react';
import { enablePush, disablePush, supported } from '../utils/pushPermission.js';
import './PushNotificationSettings.css';
import {inspectPush,checkPush} from '../utils/pushDiagnostics.js';
const API=(import.meta.env?.VITE_API_URL||'http://localhost:5000').replace(/\/$/,'');
const labels={personal_message:'Personal messages',group_message:'Group messages',voice_call:'Voice calls',video_call:'Video calls',group_voice_call:'Group voice calls',group_video_call:'Group video calls',missed_call:'Missed calls'};
async function request(path='',body){const token=localStorage.getItem('token');if(!token)throw Error('Please log in again');const response=await fetch(`${API}/api/push/settings${path}`,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store'});const data=await response.json().catch(()=>({}));if(!response.ok||!data.success)throw Error(data.message||'Settings request failed');return data;}
export default function PushNotificationSettings({busy,onBusy,accountId,renderExtraSettings}){
 const [notice,setNotice]=useState(''),[open,setOpen]=useState(false),[settings,setSettings]=useState(null),[groups,setGroups]=useState([]),[loading,setLoading]=useState(false);
 const [menu,setMenu]=useState(false); const dialog=useRef(null); const titleId=useId();
 useEffect(()=>{const el=dialog.current;if(!el)return;if(menu && !el.open)el.showModal();else if(!menu && el.open)el.close();},[menu]);
 function closeMenu(){setMenu(false);setOpen(false);}
 useEffect(()=>{if(!open)return;let active=true;request().then(data=>{if(active){setSettings(data.settings);setGroups(data.groups);}}).catch(e=>{if(active)setNotice(e.message);});return()=>{active=false;};},[open]);
 async function run(fn){onBusy(true);setLoading(true);setNotice('');try{await fn();}catch(e){setNotice(e.message);}finally{setLoading(false);onBusy(false);}}
 function diagnostics(send){return run(async()=>{const state=await inspectPush();const summary=`HTTPS/localhost: ${state.secure?'yes':'no'} | Permission: ${state.permission} | Worker: ${state.worker} | Subscription: ${state.subscription?'yes':'no'}`;try{const result=await checkPush(localStorage.getItem('token'),send);setNotice(`${summary} | ${result}`);}catch(e){setNotice(`${summary} | ${e.message}`);}});}
 function change(enable){return run(async()=>{await (enable?enablePush: disablePush)(localStorage.getItem('token'));setNotice(enable?'Notifications enabled on this browser.':'Notifications disabled on this browser.');});}
 function toggle(key,value){return run(async()=>{await request('',{[key]:value});setSettings(prev=>({...prev,[key]:value}));setNotice('Settings saved.');});}
 function mute(groupId,muted){return run(async()=>{await request('/group',{groupId,muted});setGroups(prev=>prev.map(g=>g._id===groupId?{...g,muted}:g));setNotice('Group settings saved.');});}
 return <div className="mc-push-anchor"><button type="button" className="mc-push-trigger" aria-label="Settings" title="Settings" aria-haspopup="dialog" aria-expanded={menu} onClick={()=>setMenu(true)}><NavIcon name="settings" /></button><dialog ref={dialog} className="mc-push-dialog" aria-labelledby={titleId} onClose={()=>{setMenu(false);setOpen(false);}} onClick={e=>{if(e.target===e.currentTarget)closeMenu();}}><section className="mc-push-settings" aria-label="ManChat settings"><header className="mc-push-heading"><strong id={titleId}>Settings</strong><button type="button" aria-label="Close settings" onClick={closeMenu}>✕</button></header>{renderExtraSettings?.(closeMenu,busy)}<h3 className="mc-settings-section-title">Notifications</h3><button type="button" disabled={busy||!supported()} onClick={()=>change(true)}>Enable</button><button type="button" disabled={busy||!supported()} onClick={()=>change(false)}>Disable</button><button type="button" disabled={busy} aria-expanded={open} onClick={()=>{if(!open){setSettings(null);setGroups([]);}setOpen(!open);}}>Notification preferences</button><button type="button" disabled={busy||loading} onClick={()=>diagnostics(false)}>Check status</button><button type="button" disabled={busy||loading||!supported()} onClick={()=>diagnostics(true)}>Test notification</button>{!supported()&&<small>Browser push requires HTTPS or localhost.</small>}{open&&<div className="mc-push-options">{settings?Object.entries(labels).map(([key,label])=><label key={key}><span>{label}</span><input type="checkbox" checked={settings[key]} disabled={busy||loading} onChange={e=>toggle(key,e.target.checked)}/></label>):<small>Loading settings… (close and reopen to retry)</small>}<strong>Mute group notifications</strong>{groups.map(g=><label key={g._id}><span>{g.name}</span><input type="checkbox" checked={g.muted} disabled={busy||loading} onChange={e=>mute(g._id,e.target.checked)}/></label>)}{settings&&!groups.length&&<small>No active groups</small>}</div>}{notice&&<small role="status">{notice}</small>}<ThemeSettings />
<MatrixAccountSettings key={"matrix-account-"+accountId} />
<MatrixCryptoSettings key={"crypto-"+accountId} />
<EncryptionReadiness key={"encryption-readiness-"+accountId} accountId={accountId} /><EncryptionDirectory key={"directory-"+accountId} accountId={accountId} /><InstallManChat /></section></dialog></div>;
}
