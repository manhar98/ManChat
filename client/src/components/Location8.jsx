import {useEffect,useRef,useState} from 'react';
import {makeLocation,locateOnce,readLocation} from '../utils/location8.mjs';
import './Location8.css';

export function LocationMessage({text,fallback}){
 const place=readLocation(text);
 if(!place)return fallback;
 return <span className="mc4-card">
   <strong>📍 Shared location</strong>
   <bdi>{place.query}</bdi>
   <a href={place.href} target="_blank" rel="noopener noreferrer" onClick={e=>e.stopPropagation()}>Open in Google Maps ↗</a>
 </span>;
}

export function LocationPicker({blocked,onDraft}){
 const dialog=useRef(null),ticket=useRef(0);
 const [query,setQuery]=useState('');
 const [notice,setNotice]=useState('');
 const [busy,setBusy]=useState(false);
 const draft=makeLocation(query);
 useEffect(()=>()=>{ticket.current++},[]);
 function update(value){
   ticket.current++;
   setQuery(value);setNotice('');setBusy(false);
 }
 async function locate(){
   const id=++ticket.current;
   setBusy(true);setQuery('');setNotice('Finding your location…');
   try{
     const result=await locateOnce(window.isSecureContext,navigator.geolocation);
     if(id!==ticket.current||!dialog.current?.open)return;
     setQuery(result.query);
     setNotice(result.accuracy===null?'Check the pin before sharing.':'Estimated accuracy ±'+result.accuracy+' m. Check before sharing.');
   }catch(err){
     if(id===ticket.current)setNotice(err.message||'Enter a place instead.');
   }finally{if(id===ticket.current)setBusy(false)}
 }
 function submit(e){
   e.preventDefault();
   if(blocked||busy||!draft)return;
   dialog.current.close();
   onDraft(draft.text);
 }
 return <>
   <button type="button" className="mc-aa-file mc4-trigger" disabled={blocked}
     onClick={()=>{update('');dialog.current.showModal()}}>
    <span className="mc-aa-icon" aria-hidden="true">📍</span>
    <span className="mc-aa-label"><strong>Location</strong><small>{blocked?'Finish current draft first':'Pin or address'}</small></span>
   </button>
   <dialog ref={dialog} className="mc4-dialog mc8-dialog" aria-label="Share location" onClose={()=>update('')}
    onKeyDown={e=>{if(e.key==='Escape')e.stopPropagation()}}>
    <form onSubmit={submit}>
     <strong>Share location</strong>
     <small>Share a single pin in normal chat. Anyone who sees the message can copy it.</small>
     <button type="button" disabled={busy||blocked} onClick={locate}>Use current location</button>
     <label>Place, address or coordinates
      <input maxLength={160} autoComplete="off" placeholder="Race Course, Rajkot" value={query}
       onChange={e=>update(e.target.value)}/>
     </label>
     {notice&&<small role="status">{notice}</small>}
     {draft&&<a href={draft.href} rel="noopener noreferrer" target="_blank">Check in Google Maps ↗</a>}
     <small>Opening Maps shares the search with Google. Review the message before tapping Send.</small>
     <footer><button type="button" onClick={()=>dialog.current.close()}>Cancel</button>
       <button type="submit" disabled={!draft||busy||blocked}>Add to message</button></footer>
    </form>
   </dialog>
 </>;
}
