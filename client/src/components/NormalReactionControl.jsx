import {useEffect,useRef,useState} from 'react';
import {NORMAL_EMOJIS,reactionSummary} from '../utils/normalReactionApi.mjs';
const names=['Like','Love','Laugh','Surprised','Sad','Thanks'];
export default function NormalReactionControl({item,self,open,onToggle,onClose,onReact,allowed,disabled}) {
  const {groups,mine}=reactionSummary(item.reactions,self);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const pending=useRef(null);
  useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
  async function choose(emoji){
    if(!allowed||disabled||pending.current)return;
    const controller=new AbortController();pending.current=controller;setBusy(true);setError('');
    const timer=setTimeout(()=>controller.abort(),20000);
    try{await onReact(emoji,controller.signal);if(pending.current===controller&&!controller.signal.aborted)onClose();}
    catch(err){if(pending.current===controller)setError(controller.signal.aborted||err instanceof TypeError?'Reaction not confirmed. Refresh chat before retrying.':err.message||'Reaction failed');}
    finally{clearTimeout(timer);if(pending.current===controller){pending.current=null;setBusy(false);}}
  }
  return <div className="mc-normal-reactions" data-reaction-control>
    {groups.length>0&&<div className="mc-normal-reaction-summary" aria-label="Message reactions">{groups.map(({emoji,count})=><span key={emoji} className={emoji===mine?'mc-normal-my-reaction':''} title={emoji===mine?'Your reaction':undefined}>{emoji} {count}</span>)}</div>}
    {allowed&&<button type="button" className="mc-normal-reaction-toggle" aria-label="React to message" aria-expanded={open} disabled={busy||disabled} onClick={()=>{setError('');onToggle();}}>☺ React</button>}
    {allowed&&open&&<div className="mc-normal-emoji-picker" role="group" aria-label="Choose reaction">{NORMAL_EMOJIS.map((emoji,i)=><button key={emoji} type="button" disabled={busy||disabled} aria-label={`${names[i]}${mine===emoji?' (remove reaction)':''}`} aria-pressed={mine===emoji} onClick={()=>choose(emoji)}>{emoji}</button>)}</div>}
    {error&&<p role="alert" className="mc-normal-error">{error}</p>}
  </div>;
}
