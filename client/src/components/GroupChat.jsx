import ManChatLinkText from "./ManChatLinkText.jsx";
import { groupMediaRequest, validateGroupMediaResponse } from "../utils/normalGroupMediaApi.mjs";
import { MEDIA_ACCEPT, validateNormalFile } from "../utils/normalMediaApi.mjs";
import { createVoiceRecorder } from "../utils/normalVoiceRecorder.mjs";
import { groupActionRequest, EMOJIS } from "../utils/normalGroupApi.mjs";
import "./NormalGroupChat.css";
import ActualEncryptedGroup from "./ActualEncryptedGroup.jsx";
import GroupCallHistory from "./GroupCallHistory.jsx";
import GroupVideoHistory from "./GroupVideoHistory.jsx";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import "./GroupChat.css";
import { fetchPrivateMedia } from "./privateMedia";

const API = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/$/, "");
const id = x => String(typeof x === "object" && x !== null ? x._id || x.id || "" : x || "");
const token = () => localStorage.getItem("token");
const time = x => new Date(x).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});
const events = ["group_created", "group_members_updated", "group_removed", "group_deleted", "group_role_updated", "group_settings_updated", "group_info_updated", "group_photo_updated", "new_group_message", "group_message_reaction", "group_message_edited", "group_message_deleted_for_me", "group_message_deleted_for_everyone"];
async function request(path, {method="GET", body, signal}={}) {
  const headers = {Authorization:`Bearer ${token() || ""}`};
  if(body !== undefined && !(body instanceof FormData)) headers["Content-Type"]="application/json";
  const response=await fetch(`${API}${path}`, {method,headers,signal,credentials:"omit",cache:"no-store",redirect:"error",body:body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok || data.success===false) throw Object.assign(new Error(data.message || `Request failed (${response.status})`),{status:response.status});
  return data;
}
function usePrivateBlob(path){
  const [asset,setAsset]=useState(null);
  useEffect(()=>{
    if(!path)return;
    const controller=new AbortController();let url;let active=true;
    fetchPrivateMedia(`${API}${path}`,token(),{signal:controller.signal,priority:!path.includes("/photo?")})
      .then(blob=>{if(active){url=URL.createObjectURL(blob);setAsset({path,url});}})
      .catch(e=>{if(active&&e.name!=="AbortError")setAsset({path,error:e.message});});
    return()=>{active=false;controller.abort();if(url)URL.revokeObjectURL(url);};
  },[path]);
  return asset?.path===path?asset:null;
}
function GroupVoicePreview({file}) {
  const audio=useRef(null);
  useEffect(()=>{const el=audio.current,url=URL.createObjectURL(file);if(el)el.src=url;return()=>{if(el){el.pause();el.removeAttribute("src");}URL.revokeObjectURL(url);};},[file]);
  return <audio ref={audio} controls preload="metadata" aria-label="Group voice preview"/>;
}
function Avatar({group}){
  const path=group?.groupPhoto?`/api/groups/${id(group)}/photo?preview=1&version=${encodeURIComponent(group.groupPhoto)}`:null;
  const node=useRef(null);const [visible,setVisible]=useState(()=>typeof IntersectionObserver==="undefined");
  useEffect(()=>{if(visible||!node.current||typeof IntersectionObserver==="undefined")return;const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:"100px"});observer.observe(node.current);return()=>observer.disconnect();},[visible]);
  const asset=usePrivateBlob(visible?path:null);
  return <span ref={node} className="gc-avatar">{asset?.url?<img src={asset.url} alt="Group photo" loading="lazy" decoding="async"/>:"👥"}</span>;
}
const Attachment = memo(function Attachment({groupId,message}){
  const [opened,setOpened]=useState(false);
  const asset=usePrivateBlob(opened?`/api/groups/${groupId}/media/${id(message)}`:null);
  const name=message.attachment?.fileName || "attachment";
  if(!opened)return <button type="button" onClick={()=>setOpened(true)}>Open {message.isVoiceMessage?"voice message":name}</button>;
  if(!asset)return <div><small>Loading attachment…</small><button type="button" onClick={()=>setOpened(false)}>Cancel</button></div>;
  if(asset.error)return <div><small role="alert">{asset.error}</small><button type="button" onClick={()=>setOpened(false)}>Close / retry</button></div>;
  return <div className="gc-attachment">
    {message.messageType==="image"&&<img src={asset.url} alt={name} loading="lazy" decoding="async"/>}
    {message.messageType==="video"&&<video src={asset.url} controls preload="metadata"/>}
    {message.messageType==="audio"&&<audio src={asset.url} controls preload="metadata"/>}
    {message.messageType==="document"&&<span>📄 {name}</span>}
    {message.attachment?.mimeType==="application/pdf"&&<a href={asset.url} target="_blank" rel="noreferrer">Open PDF</a>}
    <a href={asset.url} download={name}>Download</a>
    <button type="button" onClick={()=>setOpened(false)}>Close media</button>
  </div>;
});
function CreateGroup({onCreated,onCancel}){
  const [name,setName]=useState("");const [description,setDescription]=useState("");const [query,setQuery]=useState("");const [results,setResults]=useState([]);const [selected,setSelected]=useState({});const [busy,setBusy]=useState(false);const [error,setError]=useState("");
  useEffect(()=>{
    if(!query.trim())return;
    const controller=new AbortController();const timer=setTimeout(()=>request(`/api/users/search?search=${encodeURIComponent(query.trim())}`,{signal:controller.signal}).then(r=>setResults(r.users||[])).catch(e=>{if(e.name!=="AbortError")setError(e.message);}),300);
    return()=>{clearTimeout(timer);controller.abort();};
  },[query]);
  async function create(e){e.preventDefault();setBusy(true);setError("");try{const r=await request("/api/groups/create",{method:"POST",body:{name,description,memberIds:Object.keys(selected)}});onCreated(r.data);}catch(e){setError(e.message);}finally{setBusy(false);}}
  return <form className="gc-create" onSubmit={create}>
    <h3>New group</h3><label>Group name<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label>
    <label>Description<textarea maxLength={500} value={description} onChange={e=>setDescription(e.target.value)}/></label>
    <label>Search members<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Name or mobile number"/></label>
    <div className="gc-chips">{Object.values(selected).map(u=><button type="button" key={id(u)} onClick={()=>setSelected(prev=>{const next={...prev};delete next[id(u)];return next;})}>{u.name} ×</button>)}</div>
    <div className="gc-results">{query.trim()&&results.map(u=><label key={id(u)}><input type="checkbox" checked={Boolean(selected[id(u)])} onChange={e=>{const checked=e.target.checked;setSelected(prev=>{const next={...prev};if(checked)next[id(u)]=u;else delete next[id(u)];return next;});}}/>{u.name} <small>{u.phone}</small></label>)}</div>
    {error&&<p role="alert" className="gc-error">{error}</p>}
    <div className="gc-actions"><button type="button" onClick={onCancel}>Cancel</button><button className="gc-primary" disabled={busy||!name.trim()||!Object.keys(selected).length||Object.keys(selected).length>255}>Create group ({Object.keys(selected).length})</button></div>
  </form>;
}
// Group information, permissions and membership management.
function GroupSettings({group,userId,disabled,onClose,onChanged,onLifecycle}){
  const base=`/api/groups/${id(group)}`;
  const mine=group.members?.find(m=>id(m.user)===userId);
  const admin=mine?.role==="admin";
  const creator=admin&&id(group.createdBy)===userId;
  const canEdit=Boolean(mine&&(admin||group.settings?.onlyAdminsCanEdit===false));
  const canAdd=Boolean(mine&&(admin||group.settings?.onlyAdminsCanAddMembers===false));
  const [name,setName]=useState(group.name||"");
  const [description,setDescription]=useState(group.description||"");
  const [query,setQuery]=useState("");
  const [selected,setSelected]=useState({});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [searchResult,setSearchResult]=useState({query:"",items:[],error:""});
  const [searching,setSearching]=useState(false);
  const pending=useRef(false);
  const photoInput=useRef(null);
  const locked=disabled||busy;
  const memberIds=new Set((group.members||[]).map(m=>id(m.user)));
  const chosen=Object.keys(selected).filter(x=>!memberIds.has(x));
  const trimmedQuery=query.trim();
  const results=canAdd&&trimmedQuery&&searchResult.query===trimmedQuery?searchResult.items:[];
  const searchError=canAdd&&trimmedQuery&&searchResult.query===trimmedQuery?searchResult.error:"";
  useEffect(()=>{
    if(!canAdd||!trimmedQuery)return;
    const controller=new AbortController();
    const startTimer=setTimeout(()=>setSearching(true),0);
    const timer=setTimeout(async()=>{
      try{const r=await request(`/api/users/search?search=${encodeURIComponent(trimmedQuery)}`,{signal:controller.signal});if(!controller.signal.aborted)setSearchResult({query:trimmedQuery,items:r.users||[],error:""});}
      catch(e){if(!controller.signal.aborted)setSearchResult({query:trimmedQuery,items:[],error:e.message});}
      finally{if(!controller.signal.aborted)setSearching(false);}
    },300);
    return()=>{clearTimeout(startTimer);clearTimeout(timer);controller.abort();setSearching(false);};
  },[trimmedQuery,canAdd]);
  async function change(path,method,body,after){
    if(locked||pending.current)return;
    pending.current=true;setBusy(true);setError("");setNotice("");
    try{const r=await request(`${base}${path}`,{method,body});after?.();setNotice(r.message||"Saved successfully");await onChanged();}
    catch(e){setError(e.message);}
    finally{pending.current=false;setBusy(false);}
  }
  function updateInfo(e){e.preventDefault();if(!canEdit||!name.trim())return;const body={};if(name.trim()!==group.name)body.name=name.trim();if(description.trim()!==(group.description||""))body.description=description.trim();if(Object.keys(body).length)change("/info","PATCH",body);}
  function uploadPhoto(file){if(!file||!canEdit||locked)return;if(file.size>5*1024*1024){setError("Maximum group photo size is 5 MB");return;}if(!["image/jpeg","image/png","image/webp","image/gif"].includes(file.type)){setError("Choose a JPG, PNG, WebP or GIF image");return;}const form=new FormData();form.append("file",file);change("/photo","POST",form);}
  function addMembers(){if(!canAdd||!chosen.length||chosen.length+memberIds.size>256)return;change("/members","POST",{memberIds:chosen},()=>{setSelected({});setQuery("");});}
  if(!mine)return null;
  return <section className="gc-info gc-settings" aria-label="Group settings">
    <header className="gc-settings-heading"><h3>Group information</h3><button type="button" disabled={busy} onClick={onClose}>Close ✕</button></header>
    <div className="gc-settings-profile"><Avatar group={group}/><strong>{group.name}</strong><small>{memberIds.size} / 256 members</small>
      {canEdit&&<div className="gc-actions"><input ref={photoInput} type="file" hidden accept="image/jpeg,image/png,image/webp,image/gif" onChange={e=>{uploadPhoto(e.target.files?.[0]);e.target.value="";}}/><button type="button" disabled={locked} onClick={()=>photoInput.current?.click()}>Change photo</button>{group.groupPhoto&&<button type="button" disabled={locked} onClick={()=>{if(window.confirm("Remove group photo?"))change("/photo","DELETE");}}>Remove photo</button>}</div>}
    </div>
    {error&&<p role="alert" className="gc-error">{error}</p>}{notice&&<p role="status" className="gc-success">{notice}</p>}
    <div className="gc-settings-section"><h4>Name & description</h4>{canEdit?<form onSubmit={updateInfo} className="gc-settings-form"><label>Group name<input required maxLength={100} disabled={locked} value={name} onChange={e=>setName(e.target.value)}/></label><label>Description<textarea rows={3} maxLength={500} disabled={locked} value={description} onChange={e=>setDescription(e.target.value)}/></label><button className="gc-primary" disabled={locked||!name.trim()||(name.trim()===group.name&&description.trim()===(group.description||""))}>Save changes</button></form>:<p className="gc-text">{group.description||"No description"}</p>}</div>
    <div className="gc-settings-section"><h4>Group permissions</h4>{[["onlyAdminsCanSend","Send messages"],["onlyAdminsCanEdit","Edit group information"],["onlyAdminsCanAddMembers","Add members"]].map(([key,label])=>{const only=group.settings?.[key]??(key!=="onlyAdminsCanSend");return <label className="gc-permission" key={key}><span>{label}</span><span><input type="checkbox" checked={only} disabled={!admin||locked} onChange={e=>change("/settings","PATCH",{[key]:e.target.checked})}/> Admins only</span></label>;})}{!admin&&<small>Only admins can change permissions.</small>}</div>
    {canAdd&&<div className="gc-settings-section"><h4>Add members</h4><label className="gc-settings-form">Search name or phone<input value={query} maxLength={100} disabled={locked} onChange={e=>setQuery(e.target.value)}/></label>
      <div className="gc-chips">{chosen.map(x=><button key={x} type="button" disabled={locked} onClick={()=>setSelected(prev=>{const n={...prev};delete n[x];return n;})}>{selected[x]?.name||"Member"} ×</button>)}</div>
      {searching&&<small>Searching…</small>}{searchError&&<p role="alert" className="gc-error">{searchError}</p>}
      <div className="gc-results">{results.filter(u=>!memberIds.has(id(u))&&id(u)&&id(u)!==userId).map(u=><label key={id(u)}><input type="checkbox" disabled={locked} checked={!!selected[id(u)]} onChange={e=>{const checked=e.target.checked;setSelected(prev=>{const n={...prev};if(checked)n[id(u)]=u;else delete n[id(u)];return n;});}}/>{u.name} <small>{u.phone}</small></label>)}</div>
      {query.trim()&&!searching&&!searchError&&!results.some(u=>!memberIds.has(id(u))&&id(u)&&id(u)!==userId)&&<small>No available contacts found.</small>}
      <button type="button" className="gc-primary" disabled={locked||!chosen.length||memberIds.size+chosen.length>256} onClick={addMembers}>Add selected ({chosen.length})</button>
      {memberIds.size+chosen.length>256&&<p role="alert">Maximum 256 members allowed.</p>}
    </div>}
    <div className="gc-settings-section"><h4>Members ({memberIds.size})</h4>{group.members?.map(m=>{const target=id(m.user);const isOwner=target===id(group.createdBy);const self=target===userId;return <div className="gc-member-row" key={target}><div><strong>{m.user?.name||"Member"}{self?" (You)":""}</strong><small>{isOwner?"Creator":m.role==="admin"?"Admin":"Member"}</small></div>{admin&&!self&&!isOwner&&<div className="gc-actions"><button type="button" disabled={locked} onClick={()=>{const role=m.role==="admin"?"member":"admin";if(window.confirm(role==="admin"?"Make this member an admin?":"Remove admin role?"))change(`/members/${target}/role`,"PATCH",{role});}}>{m.role==="admin"?"Remove admin":"Make admin"}</button>{m.role!=="admin"&&<button type="button" className="gc-danger" disabled={locked} onClick={()=>{if(window.confirm("Remove this member?"))change(`/members/${target}`,"DELETE");}}>Remove</button>}</div>}</div>;})}</div>
    <div className="gc-lifecycle"><button type="button" className="gc-danger" disabled={locked} onClick={()=>onLifecycle(creator?"delete":"leave")}>{creator?"Delete Group":"Leave Group"}</button><p>{creator?"Remove this group for everyone. Messages and media will no longer be accessible through the app.":"Only you will leave. Other members can continue chatting."}</p></div>
  </section>;
}

function GroupRoom({groupId,userId,socket,onUnavailable,onGroupChanged,onGroupVoiceCall,onGroupVideoCall}){
  const [showHistory,setShowHistory]=useState(false);const [showVideoHistory,setShowVideoHistory]=useState(false);const [group,setGroup]=useState(null);const [messages,setMessages]=useState([]);const [pages,setPages]=useState(1);const [more,setMore]=useState(false);const [error,setError]=useState("");const [busy,setBusy]=useState(false);const [showInfo,setShowInfo]=useState(false);
  const end=useRef(null);const scroll=useRef(null);const generation=useRef(0);const loadAbort=useRef(null);const mounted=useRef(true);const stick=useRef(true);
  const base=`/api/groups/${groupId}`;
  const appendMessage=useCallback(message=>{
    if(!message?._id||id(message.group)!==groupId)return;
    setMessages(old=>old.some(m=>id(m)===id(message))?old:[...old,message].sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)||id(a).localeCompare(id(b))));
  },[groupId]);
  const load=useCallback(async()=>{
    loadAbort.current?.abort();const controller=new AbortController();loadAbort.current=controller;const seq=++generation.current;
    try{
      const [info,...history]=await Promise.all([request(base,{signal:controller.signal}),...Array.from({length:pages},(_,i)=>request(`${base}/messages?page=${i+1}`,{signal:controller.signal}))]);
      if(seq!==generation.current||controller.signal.aborted)return;
      setGroup(info.data);const unique=new Map();for(const result of history.reverse())for(const msg of result.data||[])unique.set(id(msg),msg);setMessages([...unique.values()].sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)||id(a).localeCompare(id(b))));setMore(history[0]?.hasMore===true);setError("");
    }catch(e){if(e.name!=="AbortError"&&seq===generation.current){if(e.status===404||e.status===403)onUnavailable(groupId);else setError(e.message);}}
    finally{if(loadAbort.current===controller)loadAbort.current=null;}
  },[base,pages,groupId,onUnavailable]);
  useEffect(()=>{let timer;const genRef=generation;const schedule=()=>{clearTimeout(timer);timer=setTimeout(load,150);};
    const handler=data=>{if(id(data?.groupId||data?.group)===groupId){if(data?.action==="removed"&&id(data.userId)===userId)onUnavailable(groupId);else schedule();}};
    const removed=data=>{if(id(data?.groupId)===groupId)onUnavailable(groupId);};
    const incoming=data=>{if(id(data?.group)!==groupId)return;appendMessage(data);if(loadAbort.current)schedule();};
    const listener=event=>event==="new_group_message"?incoming:(event==="group_removed"||event==="group_deleted")?removed:handler;
    for(const event of events)socket?.on(event,listener(event));socket?.on("connect",schedule);schedule();
    return()=>{clearTimeout(timer);loadAbort.current?.abort();loadAbort.current=null;genRef.current++;for(const event of events)socket?.off(event,listener(event));socket?.off("connect",schedule);};
  },[socket,groupId,userId,load,onUnavailable,appendMessage]);
  useEffect(()=>{if(stick.current)end.current?.scrollIntoView({block:"end"});},[messages]);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const mine=group?.members?.find(m=>id(m.user)===userId);
  const [chatMode,setChatMode]=useState("normal");
  const [draft,setDraft]=useState("");
  const [reply,setReply]=useState(null);
  const [edit,setEdit]=useState(null);
  const [actionError,setActionError]=useState("");
  const [sending,setSending]=useState(false);
  const writePending=useRef(false);
  const canSend=Boolean(mine&&(mine.role==="admin"||group.settings?.onlyAdminsCanSend===false));
  const [file,setFile]=useState(null);
  const [voice,setVoice]=useState(null);
  const [phase,setPhase]=useState("idle");
  const [now,setNow]=useState(()=>Date.now());
  const recorder=useRef(null);
  const uploadAbort=useRef(null);
  const recording=phase!=="idle";
  const sessionToken=token();
  useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),60000);return()=>clearInterval(t);},[]);
  useEffect(()=>{
    if(!canSend||chatMode!=="normal")return;
    const instance=createVoiceRecorder({secure:window.isSecureContext,mediaDevices:navigator.mediaDevices,Recorder:window.MediaRecorder,onState:setPhase,onFile:setVoice,onError:setActionError});
    recorder.current=instance;
    return()=>{instance.cancel(false);recorder.current=null;uploadAbort.current?.abort();};
  },[canSend,chatMode,sessionToken]);
  useEffect(()=>{if(!canSend||chatMode!=="normal"){const t=setTimeout(()=>{setFile(null);setVoice(null);setPhase("idle");},0);return()=>clearTimeout(t);}},[canSend,chatMode]);
  const locked=busy||sending||recording;
  function clearDraft(){setDraft("");setReply(null);setEdit(null);setFile(null);setVoice(null);}
  function chooseFile(e){const chosen=e.target.files?.[0];e.target.value="";if(!chosen||!canSend||locked||reply||edit||voice)return;try{validateNormalFile(chosen);setFile(chosen);setActionError("");}catch(err){setFile(null);setActionError(err.message);}}
  function startVoice(){if(!canSend||locked||reply||edit||file||voice||draft.trim())return;setActionError("");recorder.current?.start();}
  async function uploadAttachment(){
    if(!canSend||locked||writePending.current||chatMode!=="normal"||reply||edit||(!file&&!voice))return;
    const controller=new AbortController();uploadAbort.current=controller;writePending.current=true;setSending(true);setActionError("");
    const timer=setTimeout(()=>controller.abort(),90000);
    try{
      const {path,method,body,kind}=groupMediaRequest(groupId,{file:voice||file,text:voice?"":draft,voice:Boolean(voice)});
      const r=await request(path,{method,body,signal:controller.signal});
      if(!mounted.current||controller.signal.aborted||token()!==sessionToken)return;
      const item=validateGroupMediaResponse(r,{groupId,userId,kind,text:voice?"":draft});
      stick.current=true;appendMessage(item);clearDraft();await load();
    }catch(e){if(mounted.current&&token()===sessionToken)setActionError(`${controller.signal.aborted?"Upload interrupted":e.message} — refresh before retrying if the result is uncertain.`);}
    finally{clearTimeout(timer);if(uploadAbort.current===controller)uploadAbort.current=null;writePending.current=false;if(mounted.current)setSending(false);}
  }
  function switchMode(mode){if(writePending.current||recording)return;clearDraft();setActionError("");setChatMode(mode);}
  async function write(action,options,clear=false){
    if(!mine||writePending.current||busy||recording||chatMode!=="normal")return;
    writePending.current=true;setSending(true);setActionError("");
    try {
      const {path,method,body}=groupActionRequest(groupId,action,options);
      const r=await request(path,{method,body});
      if(!mounted.current)return;
      if(action==="send"){stick.current=true;appendMessage(r.data);}
      if(clear)clearDraft();
      await load();
    } catch(e){if(mounted.current)setActionError(`${e.message} — refresh before retrying if the result is uncertain.`);}
    finally{writePending.current=false;if(mounted.current)setSending(false);}
  }
  function submitMessage(e){e.preventDefault();if(locked)return;if(file||voice){uploadAttachment();return;}if(!draft.trim()||(!edit&&!canSend))return;write(edit?"edit":"send",{text:draft,messageId:edit?id(edit):undefined,replyTo:reply?id(reply):undefined},true);}

  const isCreator = Boolean(mine && mine.role === "admin" && id(group?.createdBy) === userId);
  async function groupLifecycle(kind) {
    if (busy || !mine || (kind === "delete" && !isCreator) || (kind === "leave" && isCreator)) return;
    const deleting = kind === "delete";
    const confirmed = window.confirm(deleting
      ? `Delete "${group.name}" for everyone? All members will lose access. This cannot be undone in the app.`
      : `Leave "${group.name}"? You will lose access to this group.`);
    if (!confirmed) return;
    setBusy(true);setError("");
    try {
      await request(deleting ? base : `${base}/leave`, {method: deleting ? "DELETE" : "POST"});
      if (mounted.current) onUnavailable(groupId);
    } catch (e) {
      if (mounted.current) setError(e.message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  return <section className="gc-room">
    <header className="gc-room-header"><Avatar group={group}/><div><strong>{group?.name||"Loading group…"}</strong><small>{group?.members?.length||0} members</small></div><button type="button" title="Start group voice call" aria-label="Start group voice call" disabled={!mine||busy||!onGroupVoiceCall} onClick={()=>onGroupVoiceCall({id:groupId,name:group.name})}>📞 Call</button><button type="button" title="Start group video call" aria-label="Start group video call" disabled={!mine||busy||!onGroupVideoCall} onClick={()=>onGroupVideoCall({id:groupId,name:group.name})}>Video Call</button><button type="button" disabled={!mine} onClick={()=>{setShowVideoHistory(false);setShowHistory(v=>!v);}}>History</button><button type="button" disabled={!mine} onClick={()=>{setShowHistory(false);setShowVideoHistory(v=>!v);}}>Video History</button><button onClick={()=>setShowInfo(v=>!v)}>ⓘ Info</button><button onClick={load}>Refresh</button></header>
    {mine&&<div className="ng-tabs" role="group" aria-label="Group chat mode">
      <button type="button" aria-pressed={chatMode==="normal"} disabled={locked} onClick={()=>switchMode("normal")}>Normal chat</button>
      <button type="button" aria-pressed={chatMode==="encrypted"} disabled={locked} onClick={()=>switchMode("encrypted")}>Encrypted chat</button>
    </div>}
    {mine&&chatMode==="encrypted"&&<ActualEncryptedGroup key={`${groupId}:${userId}`} groupId={groupId} allowed={Boolean(mine)}/>}

    {showHistory&&mine&&<GroupCallHistory key={`${groupId}:${userId}`} groupId={groupId} userId={userId} onClose={()=>setShowHistory(false)}/>}
    {showVideoHistory&&mine&&<GroupVideoHistory groupId={groupId} userId={userId} groupName={group?.name} onClose={()=>setShowVideoHistory(false)}/>}
    {showInfo&&group&&<GroupSettings key={`${group._id}:${group.updatedAt||""}`} group={group} userId={userId} disabled={busy} onClose={()=>setShowInfo(false)} onChanged={async()=>{await load();onGroupChanged();}} onLifecycle={groupLifecycle}/>}
    {error&&<div className="gc-error" role="alert">{error}</div>}
    {mine && chatMode==="normal" && <div className="ng-panel">
      <p className="ng-notice">Normal group chat — not end-to-end encrypted. Encrypted history stays separate.</p>
      <div className="gc-messages ng-messages" ref={scroll} onScroll={()=>{const el=scroll.current;if(el)stick.current=el.scrollHeight-el.scrollTop-el.clientHeight<80;}}>
        {more && <button type="button" disabled={locked} onClick={()=>{stick.current=false;setPages(p=>Math.min(p+1,1000));}}>Load older messages</button>}
        {messages.map(m=>{const own=id(m.sender)===userId;const age=now-Date.parse(m.createdAt);const available=!m.isDeletedForEveryone&&m.messageType!=="system";const parent=messages.find(x=>id(x)===id(m.replyTo)&&!x.isDeletedForEveryone);return <article key={id(m)} className={`gc-bubble ${own?"gc-own":""}`}>
          <strong>{m.sender?.name||"Member"}</strong>
          {available&&m.replyTo&&<blockquote className="ng-reply">{parent?`${parent.sender?.name||"Member"}: ${parent.text||"Attachment"}`:"Reply to a message"}</blockquote>}
          {available && m.attachment && <Attachment groupId={groupId} message={m}/>}
          <div className="gc-text">{m.isDeletedForEveryone?"This message was deleted":m.messageType==="system"?m.text:<ManChatLinkText text={m.text} />}</div>
          <small>{time(m.createdAt)}{m.isEdited&&!m.isDeletedForEveryone?" · Edited":""}</small>
          {available && (m.reactions||[]).length>0 && <div className="ng-reaction-summary" aria-label="Message reactions">{EMOJIS.map(emoji=>{const count=(m.reactions||[]).filter(r=>r.emoji===emoji).length;return count ? <span key={emoji}>{emoji} {count}</span> : null;})}</div>}
          <details className="ng-tools"><summary aria-label="Group message actions">⋯</summary>
          {available&&<div className="ng-reactions">{EMOJIS.map(emoji=>{const count=(m.reactions||[]).filter(r=>r.emoji===emoji).length;const mineReacted=(m.reactions||[]).some(r=>r.emoji===emoji&&id(r.user)===userId);return <button key={emoji} type="button" aria-label={`React ${emoji}`} aria-pressed={mineReacted} disabled={locked} onClick={()=>write("reaction",{messageId:id(m),emoji})}>{emoji}{count?` ${count}`:""}</button>;})}</div>}
          <div className="ng-actions">
            {available&&canSend&&<button type="button" disabled={locked||!!file||!!voice} onClick={()=>{setEdit(null);setReply(m);}}>Reply</button>}
            {available&&own&&m.messageType==="text"&&age>=0&&age<=900000&&<button type="button" disabled={locked||!!file||!!voice} onClick={()=>{setReply(null);setEdit(m);setDraft(m.text||"");}}>Edit</button>}
            <button type="button" disabled={locked} onClick={()=>{if(window.confirm("Hide this message only for you?"))write("delete-for-me",{messageId:id(m)});}}>Delete for me</button>
            {available&&own&&age>=0&&age<=86400000&&<button type="button" disabled={locked} onClick={()=>{if(window.confirm("Delete this message for everyone?"))write("delete-for-everyone",{messageId:id(m)});}}>Delete for everyone</button>}
          </div></details>
        </article>;})}<div ref={end}/>
      </div>
      {actionError&&<p role="alert" className="gc-error">{actionError}</p>}
      {!canSend&&!edit&&<p className="ng-notice">Only admins can send new messages in this group.</p>}
      {(canSend||edit)&&<form className="ng-composer" onSubmit={submitMessage}>
        {(reply||edit)&&<div className="ng-reply">{edit?"Editing message":`Reply: ${reply.text||"Attachment"}`} <button type="button" disabled={locked} onClick={clearDraft}>Cancel</button></div>}
        {file&&<div className="ng-media-preview"><span>{file.name} · {(file.size/1024).toFixed(0)} KB</span><button type="button" disabled={locked} onClick={()=>setFile(null)}>Remove</button></div>}
        {recording&&<div className="ng-media-preview" role="status"><span>{phase==="requesting"?"Waiting for microphone…":phase==="stopping"?"Finishing recording…":"● Recording (max 2 minutes)"}</span><button type="button" disabled={phase!=="recording"} onClick={()=>recorder.current?.stop()}>Stop</button><button type="button" onClick={()=>recorder.current?.cancel()}>Cancel</button></div>}
        {voice&&<div className="ng-media-preview"><GroupVoicePreview file={voice}/><button type="button" disabled={locked} onClick={()=>setVoice(null)}>Discard voice</button></div>}
        <div className="ng-input"><label className="ng-attach">📎 <input type="file" aria-label="Attach group file" accept={MEDIA_ACCEPT} disabled={locked||!canSend||!!reply||!!edit||!!voice} onChange={chooseFile}/></label><textarea aria-label="Group message" placeholder={file?"Add a caption (optional)…":"Type a group message…"} maxLength={5000} rows={2} value={draft} disabled={locked||!!voice} onChange={e=>setDraft(e.target.value)}/><button type="button" aria-label="Record group voice message" disabled={locked||!canSend||!!reply||!!edit||!!file||!!voice||!!draft.trim()} onClick={startVoice}>🎙️</button><button type="submit" className="gc-primary ng-send" aria-label={edit?"Save edit":"Send group message"} disabled={locked||(!draft.trim()&&!file&&!voice)}>{sending?"Working…":edit?"Save edit":<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13"/></svg>}</button></div>
      </form>}
    </div>}

  </section>;
}
export default function GroupChat({user,socket:existingSocket,onClose,onGroupVoiceCall,onGroupVideoCall}){
  const [groups,setGroups]=useState([]);const [selected,setSelected]=useState("");const [creating,setCreating]=useState(false);const [error,setError]=useState("");const seq=useRef(0);const active=useRef(true);const listAbort=useRef(null);const userId=id(user);const socket=existingSocket;
  useEffect(()=>{active.current=true;return()=>{active.current=false;listAbort.current?.abort();};},[]);
  const refresh=useCallback(async()=>{listAbort.current?.abort();const controller=new AbortController();listAbort.current=controller;const n=++seq.current;try{const r=await request("/api/groups",{signal:controller.signal});if(active.current&&n===seq.current){const list=r.data||[];setGroups(list);setSelected(old=>list.some(g=>id(g)===old)?old:"");setError("");}}catch(e){if(active.current&&n===seq.current&&e.name!=="AbortError")setError(e.message);}finally{if(listAbort.current===controller)listAbort.current=null;}},[]);
  const unavailable=useCallback(groupId=>{setSelected(old=>old===groupId?"":old);setGroups(old=>old.filter(g=>id(g)!==groupId));refresh();},[refresh]);
  useEffect(()=>{let timer;const schedule=()=>{clearTimeout(timer);timer=setTimeout(refresh,150);};
    const removed=data=>{unavailable(id(data?.groupId));};
    const incoming=data=>{const gid=id(data?.group);if(!gid)return;setGroups(old=>{const item=old.find(g=>id(g)===gid);return item&&old[0]!==item?[item,...old.filter(g=>id(g)!==gid)]:old;});if(listAbort.current)schedule();};
    const listEvents=events.filter(e=>!e.startsWith("group_message_"));
    const listener=e=>e==="new_group_message"?incoming:(e==="group_removed"||e==="group_deleted")?removed:schedule;
    for(const event of listEvents)socket?.on(event,listener(event));socket?.on("connect",schedule);schedule();
    return()=>{clearTimeout(timer);for(const event of listEvents)socket?.off(event,listener(event));socket?.off("connect",schedule);};
  },[socket,refresh,unavailable]);
  useEffect(()=>{const handler=e=>{if(e.key==="Escape")onClose();};document.addEventListener("keydown",handler);return()=>document.removeEventListener("keydown",handler);},[onClose]);
  return <div className="gc-overlay" role="dialog" aria-modal="true" aria-label="Group chats"><div className="gc-shell"><header className="gc-top"><strong>Man Chat · Groups</strong><button onClick={onClose} aria-label="Close groups">✕</button></header><div className="gc-layout"><aside className={`gc-list ${selected||creating?"gc-mobile-hide":""}`}><div className="gc-actions"><button className="gc-primary" onClick={()=>{setCreating(true);setSelected("");}}>＋ New group</button><button onClick={refresh}>Refresh</button></div>{error&&<p className="gc-error" role="alert">{error}</p>}{groups.map(g=><button className={`gc-group-row ${selected===id(g)?"gc-active":""}`} key={id(g)} onClick={()=>{setSelected(id(g));setCreating(false);}}><Avatar group={g}/><span><strong>{g.name}</strong><small>{g.members?.length||0} members</small></span></button>)}{!groups.length&&<p className="gc-empty">No groups yet.</p>}</aside><main className={`gc-main ${!selected&&!creating?"gc-mobile-hide":""}`}>{selected&&<button className="gc-back" onClick={()=>setSelected("")}>← Groups</button>}{creating?<CreateGroup onCancel={()=>setCreating(false)} onCreated={g=>{setCreating(false);setGroups(prev=>[g,...prev.filter(x=>id(x)!==id(g))]);setSelected(id(g));refresh();}}/>:selected?<GroupRoom key={selected} groupId={selected} userId={userId} socket={socket} onUnavailable={unavailable} onGroupChanged={refresh} onGroupVoiceCall={onGroupVoiceCall} onGroupVideoCall={onGroupVideoCall}/>:<p className="gc-empty">Select a group or create a new one.</p>}</main></div></div></div>;
}
