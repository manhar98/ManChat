import {useEffect,useRef,useState} from 'react';
import {parsePoll} from '../utils/poll5.mjs';
import {EventOrText} from './Event6.jsx';
import './Poll5.css';

export function PollPicker({blocked,onDraft}){
 const dialog=useRef(null);
 const [question,setQuestion]=useState('');
 const [options,setOptions]=useState(['','']);
 const values=[question,...options].map(x=>x.trim());
 const text='📊 '+values.join(' | ');
 const valid=values.every(x=>!x.includes('|'))&&parsePoll(text);
 return <>
  <button type="button" className="mc-aa-file mc4-trigger" disabled={blocked}
    onClick={()=>{setQuestion('');setOptions(['','']);dialog.current.showModal()}}>
   <span className="mc-aa-icon" aria-hidden="true">📊</span>
   <span className="mc-aa-label"><strong>Poll</strong><small>{blocked?'Finish current draft first':'One vote each'}</small></span>
  </button>
  <dialog ref={dialog} className="mc4-dialog" aria-label="Create poll" onKeyDown={e=>{if(e.key==='Escape')e.stopPropagation()}}>
   <form onSubmit={e=>{e.preventDefault();if(valid&&!blocked){dialog.current.close();onDraft(text)}}}>
    <strong>Create poll</strong>
    <label>Question<input maxLength={180} required value={question} onChange={e=>setQuestion(e.target.value)}/></label>
    {options.map((value,i)=><label key={i}>Option {i+1}
      <input required value={value} maxLength={80} onChange={e=>setOptions(options.map((o,j)=>j===i?e.target.value:o))}/>
    </label>)}
    <footer>
     {options.length<6&&<button type="button" onClick={()=>setOptions([...options,''])}>+ Option</button>}
     {options.length>2&&<button type="button" onClick={()=>setOptions(options.slice(0,-1))}>Remove last</button>}
    </footer>
    <small>Use distinct options without |. Votes are visible in this chat. Editing resets results.</small>
    <footer><button type="button" onClick={()=>dialog.current.close()}>Cancel</button>
     <button type="submit" disabled={!valid||blocked}>Add to message</button></footer>
   </form>
  </dialog>
 </>;
}
export function PollOrText({item,...props}){
 const parsed=item.messageType==='text'&&parsePoll(item.text);
 return parsed ? <Ballot key={item._id+item.text+item.editedAt} id={item._id} source={item.text} {...parsed} {...props}/> : <EventOrText item={item}/>;
}
function Ballot({id,source,question,options,api,auth,socket,allowed}){
 const root=useRef(null),actions=useRef(null);
 const [state,setState]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{
   if(!allowed||!auth){
     const t=setTimeout(()=>{setState(null);setError('');setBusy(false);},0);
     return ()=>clearTimeout(t);
   }
   let active=true,visible=false,running=false,dirty=false;
   const cancel=new AbortController();
   async function load(choice){
     if(!active||!visible)return;
     if(running){if(choice===undefined)dirty=true;return}
     const vote=choice!==undefined;
     running=true;setBusy(true);setError('');
     const timer=new AbortController();
     const abort=()=>timer.abort();
     cancel.signal.addEventListener('abort',abort);
     const timeout=setTimeout(abort,15000);
     try{
       const r=await fetch(api.replace(/\/$/,'')+'/api/messages/poll5/'+id,{
        method:vote?'POST':'GET',signal:timer.signal,redirect:'error',credentials:'omit',cache:'no-store',
        headers:{Authorization:'Bearer '+auth,...(vote?{'Content-Type':'application/json'}:{})},
        body:vote?JSON.stringify({source,choice:choice.value,version:choice.version}):undefined});
       if(!r.ok)throw Error();
       const data=await r.json();
       if(data.source!==source||!Array.isArray(data.counts)||data.counts.length!==options.length)throw Error();
       if(active)setState(data);
     }catch{if(active){setState(null);setError(vote?'Vote unconfirmed. Refresh results.':'Results unavailable.')}}finally{
       clearTimeout(timeout);cancel.signal.removeEventListener('abort',abort);
       running=false;
       if(active){setBusy(false);if(dirty){dirty=false;load()}}
     }
   }
   actions.current=load;
   const refresh=()=>load();
   const changed=e=>{if(e?.id===id)refresh()};
   socket?.on('poll5_changed',changed);socket?.on('connect',refresh);
   let observer;
   if(typeof IntersectionObserver==='function'){
     observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;if(visible)refresh()});
     observer.observe(root.current);
   }else{visible=true;refresh()}
   return ()=>{active=false;actions.current=null;cancel.abort();observer?.disconnect();socket?.off('poll5_changed',changed);socket?.off('connect',refresh)};
 },[api,auth,id,source,socket,allowed,options.length]);
 const total=state?.counts.reduce((a,b)=>a+b,0)||0;
 return <span className="mc5" ref={root}>
   <strong>📊 {question}</strong>
   <small>One vote each · Not anonymous</small>
   {options.map((o,i)=><button key={i} type="button" aria-pressed={state?.mine===i} disabled={!allowed||busy||!state}
    style={{'--fill':(total?100*state.counts[i]/total:0)+'%'}}
    onClick={()=>actions.current?.({value:state.mine===i?null:i,version:state.version})}>
     <span>{state?.mine===i?'✓ ':''}{o}</span><b>{state?.counts[i]??'–'}</b></button>)}
   <small aria-live="polite">{!allowed?'Voting unavailable':error||(!state?'Loading results…':total+' votes · Tap your choice again to undo')}</small>
   {allowed&&error&&<button type="button" disabled={busy} onClick={()=>actions.current?.()}>Refresh results</button>}
 </span>
}
