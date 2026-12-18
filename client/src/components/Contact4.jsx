import {useState,useRef} from "react";
import {contactText,readContact} from "../utils/contact4.mjs";
import { LocationMessage } from "./Location8.jsx";
import ManChatLinkText from "./ManChatLinkText.jsx";
import "./Contact4.css";

export function ContactMessage({text}){
  const card=readContact(text);
  if(!card)return <LocationMessage text={text} fallback={<ManChatLinkText text={text}/>}/>;
  return <span className="mc4-card">
    <strong><bdi>{card.name}</bdi></strong>
    <a dir="ltr" href={"tel:"+card.phone} onClick={e=>e.stopPropagation()}>{card.phone}</a>
    <small>Shared contact · Unverified</small>
  </span>;
}
export function ContactPicker({onDraft,blocked}){
  const dialog=useRef(null);
  const generation=useRef(0);
  const [name,setName]=useState("");
  const [phone,setPhone]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const supported=typeof navigator!=="undefined" && typeof navigator.contacts?.select==="function";
  const draft=contactText(name,phone);
  function clear(){
    generation.current++;
    setName("");setPhone("");setNotice("");setBusy(false);
  }
  async function pick(){
    const id=++generation.current;
    setBusy(true);setNotice("");
    try{
      const [entry]=await navigator.contacts.select(["name","tel"],{multiple:false});
      if(id!==generation.current || !dialog.current?.open || !entry)return;
      setName(entry.name?.[0]||"");setPhone(entry.tel?.[0]||"");
      if(entry.tel?.length>1)setNotice("First number selected. Check it before sharing.");
    }catch(e){
      if(id===generation.current && e?.name!=="AbortError")setNotice("Enter the name and number manually.");
    }finally{if(id===generation.current)setBusy(false)}
  }
  return <>
    <button type="button" disabled={blocked} className="mc-aa-file mc4-trigger"
      onClick={()=>{clear();dialog.current.showModal()}}>
      <span className="mc-aa-icon" aria-hidden="true">👤</span>
      <span className="mc-aa-label"><strong>Contact</strong><small>{blocked?"Finish current draft first":"Share a number"}</small></span>
    </button>
    <dialog className="mc4-dialog" ref={dialog} aria-label="Share contact" onClose={clear}
      onKeyDown={e=>{if(e.key==="Escape")e.stopPropagation()}}>
      <form onSubmit={e=>{
        e.preventDefault();
        if(!draft||busy||blocked)return;
        dialog.current.close();onDraft(draft);
      }}>
        <strong>Share contact</strong>
        {supported && <button type="button" disabled={busy} onClick={pick}>Choose from phone</button>}
        <label>Name<input required maxLength={80} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label>
        <label>Phone number<input required type="tel" dir="ltr" maxLength={40} value={phone} disabled={busy} onChange={e=>setPhone(e.target.value)}/></label>
        {notice && <small role="status">{notice}</small>}
        <output>{draft || "Enter a name and 7–15 digits. Country code optional."}</output>
        <small>Share only with permission. Review the draft before tapping Send.</small>
        <footer><button type="button" onClick={()=>dialog.current.close()}>Cancel</button>
          <button type="submit" disabled={busy||!draft||blocked}>Add to message</button></footer>
      </form>
    </dialog>
  </>;
}
