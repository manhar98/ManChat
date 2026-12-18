/* eslint-disable react-refresh/only-export-components */
import {useState,useRef,useEffect} from 'react';
import './PersonalListActions.css';

const labels={clear:'Clear Chat',delete:'Delete Chat',remove:'Delete Contact',add:'Add Contact'};
const notes={
 clear:'Hide all current normal messages and remove their stars for you. The chat stays in its list.',
 delete:'Hide all current normal messages for you and remove the chat, pin and archive entry. A new message brings it back.',
 remove:'Remove from My Contacts only. Chats, phone contacts and registered user search stay available.',
 add:'Save this person in your ManChat contact list.'
};

export function usePersonalMenu(){
 const [view,setView]=useState(null);
 const press=useRef(null),suppress=useRef(0);
 function stop(){clearTimeout(press.current?.timer);press.current=null}
 useEffect(()=>()=>clearTimeout(press.current?.timer),[]);
 function open(person){stop();setView({person})}
 function gestures(person){
   return {
    onContextMenu:e=>{e.preventDefault();open(person)},
    onPointerDown:e=>{
      stop();suppress.current=0;
      if(!e.isPrimary||e.pointerType==='mouse'||e.button!==0)return;
      press.current={x:e.clientX,y:e.clientY,timer:setTimeout(()=>{
        suppress.current=Date.now()+900;open(person);
      },550)};
    },
    onPointerMove:e=>{const p=press.current;if(p&&Math.hypot(e.clientX-p.x,e.clientY-p.y)>10)stop()},
    onPointerUp:stop,onPointerCancel:stop,onPointerLeave:stop,
    onClickCapture:e=>{if(Date.now()<suppress.current){e.preventDefault();e.stopPropagation()}}
   }
 }
 return {view,setView,gestures,open};
}

export function PersonalListDialog({menu,tools,contacts,recent,api,token,onChanged,select}){
 const dialog=useRef(null),pending=useRef(false),alive=useRef(false);
 const [query,setQuery]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const {person,action,book}=menu.view;
 const hasChat=recent.some(c=>c._id===person?._id);
 const id=String(person?._id||'');
 const archived=tools.archived.has(id);
 const pinned=tools.pinned.has(id);
 const muted=tools.muted.has(id);
 function runTool(callback){
   if(pending.current||!person)return;
   close();
   callback(person);
 }
 const saved=contacts?.some(c=>c._id===person?._id);
 function close(){if(!pending.current)menu.setView(null)}
 function show(view){if(!pending.current){setError('');menu.setView(view)}}
 useEffect(()=>{
   const node=dialog.current;alive.current=true;
   if(!node.open)node.showModal();
   return ()=>{alive.current=false;node.close()};
 },[]);
 useEffect(()=>{dialog.current.querySelector('[data-safe]')?.focus()},[person,action]);
 async function confirm(){
   if(pending.current||!person||!action)return;
   const auth=token();
   if(!auth){setError('Please sign in again');return}
   pending.current=true;setBusy(true);setError('');
   try{
     const r=await fetch(api.replace(/\/$/,'')+'/api/messages/personal-list/'+encodeURIComponent(person._id),{
       method:'POST',credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(30000),
       headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify({action})
     });
     const data=await r.json();
     if(!r.ok||data.success!==true)throw Error();
     if(alive.current&&auth===token()){
       onChanged({peer:person._id,action});
       menu.setView(null);
     }
   }catch{if(alive.current)setError('Change unconfirmed. Refresh and check before trying again.')}
   finally{pending.current=false;if(alive.current)setBusy(false)}
 }
 const rows=(contacts||[]).filter(c=>(c.name+' '+c.phone).toLowerCase().includes(query.trim().toLowerCase()));
 return <dialog className="mc-personal" ref={dialog} aria-labelledby="personal-title"
   onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();close()}}>
  <header><strong id="personal-title">{person?person.name||'Chat options':'My Contacts'}</strong>
   <button type="button" data-safe="" disabled={busy} onClick={close} aria-label="Close">×</button></header>
  {!person?<section>
    <input type="search" aria-label="Filter contacts" placeholder="Name or phone" value={query} onChange={e=>setQuery(e.target.value)}/>
    <small>Includes recent chats unless you remove the contact.</small>
    {!rows.length&&<p>No contacts found. Use registered user search to add a contact.</p>}
    {rows.map(c=><div key={c._id} className="mp-row">
     <button type="button" onClick={()=>{close();select(c)}}>{c.name}<small>{c.phone}</small></button>
     <button type="button" onClick={()=>show({person:c,book:true})} aria-label={'Options for '+c.name}>⋯</button>
    </div>)}
  </section>:<section>
   <small>{person.phone}</small>
   {!action?<>
    {(hasChat||archived)&&<div className="mp-tools" role="group" aria-label="Chat settings">
     {!archived&&<button type="button" disabled={tools.pinBusy} onClick={()=>runTool(tools.pin)}>
      <span aria-hidden="true">📌</span>{pinned?'Unpin chat':'Pin chat'}
     </button>}
     <button type="button" disabled={tools.archiveBusy} onClick={()=>runTool(tools.archive)}>
      <span aria-hidden="true">🗃️</span>{archived?'Unarchive chat':'Archive chat'}
     </button>
     <button type="button" disabled={tools.muteBusy} onClick={()=>runTool(tools.mute)}>
      <span aria-hidden="true">{muted?'🔕':'🔔'}</span>{muted?'Manage mute / Unmute':'Mute notifications'}
     </button>
    </div>}
    {hasChat&&<button type="button" onClick={()=>show({person,book,action:'clear'})}>Clear Chat</button>}
    {hasChat&&<button type="button" className="mp-danger" onClick={()=>show({person,book,action:'delete'})}>Delete Chat</button>}
    <button type="button" disabled={!contacts} onClick={()=>show({person,book,action:saved?'remove':'add'})}>{saved?'Delete Contact':'Add Contact'}</button>
    {book&&<button type="button" onClick={()=>show({book:true})}>Back to contacts</button>}
   </>:<>
    <strong>{labels[action]}?</strong><p>{notes[action]}</p>
    {['clear','delete'].includes(action)&&<small>This cannot be undone here. The other person’s copy, encrypted chats and Saved Messages stay unchanged.</small>}
    <button type="button" disabled={busy} onClick={()=>show({person,book})}>Cancel</button>
    <button type="button" className={action==='add'?'':'mp-danger'} disabled={busy||!!error} onClick={confirm}>{busy?'Working…':labels[action]}</button>
   </>}
   {error&&<p role="alert">{error}</p>}
  </section>}
 </dialog>
}
