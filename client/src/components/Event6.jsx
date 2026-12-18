import {useRef,useState} from 'react';
import {draftEvent,parseEvent,calendar} from '../utils/event6.mjs';
import {ContactMessage} from './Contact4.jsx';
import './Event6.css';

export function EventPicker({blocked,onDraft}){
 const ref=useRef(null);
 const [error,setError]=useState('');
 function submit(e){
   e.preventDefault();
   if(blocked)return;
   let text;
   try {text=draftEvent(Object.fromEntries(new FormData(e.currentTarget)))}
   catch(err){setError(err.message);return}
   ref.current.close();
   onDraft(text);
 }
 return <>
  <button type="button" className="mc-aa-file mc4-trigger" disabled={blocked}
    onClick={()=>{setError('');ref.current.querySelector('form').reset();ref.current.showModal()}}>
   <span className="mc-aa-icon" aria-hidden="true">📅</span>
   <span className="mc-aa-label"><strong>Event</strong><small>{blocked?'Finish current draft first':'Share a date and place'}</small></span>
  </button>
  <dialog ref={ref} className="mc4-dialog mc6-dialog" aria-label="Create event" onKeyDown={e=>{if(e.key==='Escape')e.stopPropagation()}}>
   <form onSubmit={submit}>
    <strong>Create event</strong>
    <label>Event name<input name="title" required maxLength={80} placeholder="Study session"/></label>
    <small>Local time · {Intl.DateTimeFormat().resolvedOptions().timeZone}. Draft uses UTC.</small>
    <label>Starts<input type="datetime-local" name="start" required/></label>
    <label>Ends<input type="datetime-local" name="end" required/></label>
    <label>Location (optional)<input name="place" maxLength={100}/></label>
    <label>Details (optional)<input name="note" maxLength={180}/></label>
    {error&&<span role="alert">{error}</span>}
    <footer><button type="button" onClick={()=>ref.current.close()}>Cancel</button>
     <button type="submit" disabled={blocked}>Add to message</button></footer>
   </form>
  </dialog>
 </>;
}
const format=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'});
export function EventOrText({item}){
 const event=item.messageType==='text'&&parseEvent(item.text);
 if(!event)return <ContactMessage text={item.text}/>;
 const {title,start,end,place,note}=event;
 function download(e){
   e.stopPropagation();
   const a=document.createElement('a');
   const url=URL.createObjectURL(new Blob([calendar(item.text,item._id)],{type:'text/calendar;charset=utf-8'}));
   a.href=url;a.download='ManChat-event.ics';
   document.body.appendChild(a);a.click();a.remove();
   setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
 return <span className="mc6-card">
   <strong>📅 {title}</strong>
   <time dateTime={start}>Starts · {format.format(new Date(start))}</time>
   <time dateTime={end}>Ends · {format.format(new Date(end))}</time>
   <small>{format.resolvedOptions().timeZone}</small>
   {place&&place!=='—'&&<span>📍 {place}</span>}
   {note&&note!=='—'&&<span>{note}</span>}
   {/^[a-f0-9]{24}$/i.test(item._id)&&<button type="button" onClick={download}>Save calendar file (.ics)</button>}
 </span>;
}
