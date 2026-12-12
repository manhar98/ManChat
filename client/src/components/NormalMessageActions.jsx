import {useEffect,useRef,useState} from 'react';
import {isNormalText,normalAction} from '../utils/normalActionsApi.mjs';
export default function NormalMessageActions({item,apiUrl,authToken,senderId,peerId,allowed,disabled,canEdit,contacts,onReply,onResult}) {
  const id=v=>v&&typeof v==='object'?String(v._id||v.id||''):String(v||'');
  const own=id(item.sender)===senderId, textOnly=isNormalText(item);
  const [open,setOpen]=useState(false),[action,setAction]=useState(''),[text,setText]=useState(''),[target,setTarget]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const pending=useRef(null);
  useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[authToken,peerId,senderId]);
  function choose(next){setAction(next);setError('');setText(next==='edit'?item.text:'');setTarget('');}
  async function submit(e){
    e.preventDefault();
    if(disabled || pending.current || !action || ((action==='edit'||action==='forward')&&(!allowed||!textOnly)) || (action==='edit'&&(!own||!canEdit)) || (action==='everyone'&&!own))return;
    if((action==='me'||action==='everyone')&&!window.confirm(action==='me'?'Delete this message for you?':'Delete this message for everyone?'))return;
    const controller=new AbortController();pending.current=controller;setBusy(true);setError('');
    const timer=setTimeout(()=>controller.abort(),20000);
    try{
      const result=await normalAction({apiUrl,authToken,senderId,peerId,messageId:id(item._id),action,text,receiverId:target,signal:controller.signal});
      if(pending.current!==controller||controller.signal.aborted)return;
      onResult({action,messageId:id(item._id),item:result,token:authToken});
      setOpen(false);setAction('');
    }catch(err){if(pending.current===controller)setError(controller.signal.aborted||err instanceof TypeError?'Action not confirmed. Check chat before retrying.':err.message||'Action failed');}
    finally{clearTimeout(timer);if(pending.current===controller){pending.current=null;setBusy(false);}}
  }
  return <div className="mc-normal-actions">
    <button type="button" aria-expanded={open} aria-label="Message actions" disabled={busy||disabled} onClick={()=>{setOpen(v=>!v);setAction('');setError('');}}>⋯</button>
    {open&&<div className="mc-normal-action-menu">
      {allowed&&textOnly&&<button type="button" disabled={busy||disabled} onClick={()=>{onReply(item);setOpen(false);}}>Reply</button>}
      {allowed&&textOnly&&own&&canEdit&&<button type="button" disabled={busy||disabled} onClick={()=>choose('edit')}>Edit</button>}
      {allowed&&textOnly&&<button type="button" disabled={busy||disabled} onClick={()=>choose('forward')}>Forward</button>}
      <button type="button" disabled={busy||disabled} onClick={()=>choose('me')}>Delete for me</button>
      {own&&!item.isDeletedForEveryone&&<button type="button" disabled={busy||disabled} onClick={()=>choose('everyone')}>Delete for everyone</button>}
      {action&&<form onSubmit={submit}>
        {action==='edit'&&<textarea aria-label="Edit message" value={text} maxLength={5000} required disabled={busy||disabled} onChange={e=>setText(e.target.value)}/>}
        {action==='forward'&&<><label>Forward text to<select aria-label="Forward recipient" value={target} required disabled={busy||disabled} onChange={e=>setTarget(e.target.value)}><option value="">Choose contact</option>{contacts.map(c=><option key={id(c._id)} value={id(c._id)}>{c.name||'Contact'}</option>)}</select></label></>}
        <button type="submit" disabled={busy||disabled||(action==='edit'&&!text.trim())||(action==='forward'&&!target)}>{busy?'Working…':action==='edit'?'Save edit':action==='forward'?'Send forward':'Confirm delete'}</button>
        <button type="button" disabled={busy||disabled} onClick={()=>choose('')}>Cancel</button>
      </form>}
      {error&&<p role="alert">{error}</p>}
    </div>}
  </div>;
}
