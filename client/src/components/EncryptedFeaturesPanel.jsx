import {useEffect,useRef,useState} from 'react';
import {targets,operate} from '../matrix/actualFeatures.mjs';
import {bookmarkKey,readMarks,saveMark,selected,forwardCopy,markRead,typingPulse} from '../matrix/chatExtras.mjs';
import {destination} from '../matrix/forwardDestination.mjs';
const api=(import.meta.env.VITE_API_URL||'http://localhost:5000').replace(/\/$/,'');
export default function EncryptedFeaturesPanel({context}){
 const marksKey=`${context.own}:${context.id}`;
 const [rows,setRows]=useState([]),[id,setId]=useState(''),[action,setAction]=useState('reply'),[text,setText]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[kind,setKind]=useState('personal'),[dest,setDest]=useState(''),[marksState,setMarksState]=useState(()=>({key:marksKey,value:readMarks(localStorage,context)})),[typing,setTyping]=useState([]),[readers,setReaders]=useState([]);
 const marks=marksState.key===marksKey?marksState.value:readMarks(localStorage,context);
 const lock=useRef(false),alive=useRef(true),latest=useRef(context);
 useEffect(()=>{latest.current=context;},[context]);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 async function load(){const c=latest.current;const room=await c.guard();if(!c.isCurrent()||!alive.current)throw Error('Chat changed');setRows(targets(room,c.members));setTyping(room.currentState.getMembers().filter(m=>m.typing&&m.userId!==c.own&&c.members.includes(m.userId)).map(m=>m.userId));}
 async function run(fn){if(lock.current)return;lock.current=true;setBusy(true);setStatus('');try{await fn();}catch(e){if(alive.current){setStatus(e.message);setRows([]);setTyping([]);setReaders([]);}}finally{lock.current=false;if(alive.current)setBusy(false);}}
 return <details style={{border:'1px solid #888',padding:8,marginTop:8}}><summary>Encrypted message tools</summary><p>Stars and pins are private to this browser profile (event IDs only). Read receipts and typing expose activity metadata to the homeserver. No automatic sharing.</p>
 <button type="button" disabled={busy} onClick={()=>run(load)}>Refresh messages / typing</button>
 <select aria-label="Message target" value={id} disabled={busy} onChange={e=>{setId(e.target.value);setReaders([]);}}><option value="">Select message</option>{rows.map(r=><option key={r.id} value={r.id}>{marks.stars.includes(r.id)?'★ ':''}{marks.pin===r.id?'Pinned: ':''}{r.sender}: {r.body.slice(0,80)}</option>)}</select>
 <select aria-label="Message action" value={action} disabled={busy} onChange={e=>{setAction(e.target.value);setText('');}}>{['reply','edit','delete','forward','reaction','cross-room forward'].map(a=><option key={a}>{a}</option>)}</select>
 {action==='reaction'?<select aria-label="Reaction" value={text} onChange={e=>setText(e.target.value)}><option value="">Choose emoji</option>{['👍','❤️','😂','😮','😢','🙏'].map(v=><option key={v}>{v}</option>)}</select>:['reply','edit'].includes(action)&&<input aria-label="New message text" value={text} maxLength={4000} onChange={e=>setText(e.target.value)}/>}
 {action==='cross-room forward'&&<div><select aria-label="Destination type" value={kind} onChange={e=>setKind(e.target.value)}><option value="personal">Personal contact</option><option value="group">Group</option></select><input aria-label="Destination ManChat ID" placeholder="24-character ManChat ID" value={dest} onChange={e=>setDest(e.target.value.trim())}/></div>}
 <button type="button" disabled={busy||!id} onClick={()=>run(async()=>{const c=latest.current;let result;if(action==='cross-room forward'){const d=await destination(c,kind,dest,{api});if(!window.confirm('Send a new encrypted text copy to the mapped destination '+d.id+'?'))return;result=await forwardCopy(c,id,d);}else{if(['delete','forward'].includes(action)&&!window.confirm(action==='delete'?'Request redaction? Existing copies may remain.':'Send a copy to this same room?'))return;result=await operate(c,action,id,text);}if(alive.current){setStatus(result);setText('');await load();}})}>Apply action</button>
 {['star','pin'].map(k=><button key={k} type="button" disabled={busy||!id} onClick={()=>run(async()=>{const c=latest.current;await selected(c,id);setMarksState({key:`${c.own}:${c.id}`,value:saveMark(localStorage,c,k,id)});})}>Toggle local {k}</button>)}
 <button type="button" disabled={busy} onClick={()=>run(async()=>{localStorage.removeItem(bookmarkKey(latest.current));setMarksState({key:`${latest.current.own}:${latest.current.id}`,value:{stars:[],pin:''}});})}>Clear saved stars / pin</button>
 <p>Saved stars: {marks.stars.length}. {marks.pin?'Local pin saved.':''}</p>
 <button type="button" disabled={busy||!id} onClick={()=>run(async()=>{if(!window.confirm('Share read activity with this room?'))return;await markRead(latest.current,id);setStatus('Read receipt sent');})}>Mark selected as read</button>
 <button type="button" disabled={busy||!id} onClick={()=>run(async()=>{const c=latest.current;const {room}=await selected(c,id);const event=room.getLiveTimeline().getEvents().find(e=>e.getId()===id);setReaders((room.getReceiptsForEvent(event)||[]).filter(r=>r.type==='m.read'&&r.userId!==c.own&&c.members.includes(r.userId)).map(r=>r.userId));})}>Check read receipts</button>
 <p>Public readers: {readers.join(', ')||'None shown'}</p>
 <button type="button" disabled={busy} onClick={()=>run(async()=>{if(!window.confirm('Share typing activity for 5 seconds?'))return;await typingPulse(latest.current);setStatus('Typing activity sent');})}>Share typing (5 seconds)</button><p>Typing at last refresh: {typing.join(', ')||'None'}</p><p role="status">{status}</p></details>;
}
