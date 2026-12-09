import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './StatusPanel.css';
import { fetchPrivateMedia } from './privateMedia';

const BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '') + '/api/status';
const MAX_BYTES = 10 * 1024 * 1024;
const MEDIA_TYPES = ['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm'];
const COLORS = ['#075e54','#2563eb','#9333ea','#db2777','#ea580c','#111827','#be123c','#0891b2'];
const idOf = v => String(typeof v === 'object' ? v?._id || v?.id || '' : v || '');
const dateLabel = v => new Date(v).toLocaleString([], {dateStyle:'short',timeStyle:'short'});
const active = s => Date.parse(s.expiresAt) > Date.now();
const oldest = (a,b) => Date.parse(a.createdAt) - Date.parse(b.createdAt);
const privacyLabel = {contacts:'My contacts',except:'My contacts except…',only:'Only share with…'};
const defaults = {privacy:'contacts',excludedUsers:[],allowedUsers:[]};

async function api(path, {method='GET',body,signal,blob=false}={}) {
  const token = localStorage.getItem('token');
  if (!token) throw new Error('Please log in again.');
  if (blob && method === 'GET') return fetchPrivateMedia(BASE+path, token, {signal, priority:true});
  const headers = {Authorization:`Bearer ${token}`};
  if (body && !(body instanceof FormData)) headers['Content-Type']='application/json';
  const response = await fetch(BASE+path, {method,headers,signal,cache:'no-store',body:body instanceof FormData ? body : body ? JSON.stringify(body) : undefined});
  if (blob && response.ok) return response.blob();
  const result = await response.json().catch(()=>null);
  if (!response.ok || !result?.success) throw new Error(result?.message || `Request failed (${response.status})`);
  return result;
}

function useObjectUrl(file) {
  const [asset,setAsset] = useState(null);
  useEffect(()=>{
    if (!file) return;
    const next=URL.createObjectURL(file);
    const t=setTimeout(()=>setAsset({file,url:next}),0);
    return ()=>{clearTimeout(t);URL.revokeObjectURL(next);};
  },[file]);
  return asset?.file===file ? asset.url : '';
}

function StoryViewer({status,own,index,total,onNext,onPrev,onClose,onViewed,onDeleted}) {
  const id=idOf(status); const video=status.statusType==='video';
  const [attempt,setAttempt]=useState(0);
  const mediaKey=`${id}:${attempt}:${status.statusType}`;
  const [mediaState,setMediaState]=useState({key:'',src:'',error:''});
  const [readyKey,setReadyKey]=useState('');
  const src=mediaState.key===mediaKey?mediaState.src:'';
  const error=mediaState.key===mediaKey?mediaState.error:'';
  const ready=status.statusType==='text'||readyKey===mediaKey;
  const [paused,setPaused]=useState(false);const [focused,setFocused]=useState(false);
  const [progress,setProgress]=useState(0);const [reply,setReply]=useState('');
  const [busy,setBusy]=useState(false);const [notice,setNotice]=useState('');
  const [viewers,setViewers]=useState(null);const [viewerBusy,setViewerBusy]=useState(false);
  const [viewCount,setViewCount]=useState(status.viewCount||0);
  const nextRef=useRef(onNext);
  const viewedRef=useRef(onViewed);
  useEffect(()=>{nextRef.current=onNext;viewedRef.current=onViewed;},[onNext,onViewed]);
  const sentView=useRef(false);const videoRef=useRef(null);const mounted=useRef(true);const viewerAbort=useRef(null);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;viewerAbort.current?.abort();};},[]);
  useEffect(()=>{
    if (status.statusType==='text') return;
    const abort=new AbortController();let url='';
    api(`/media/${id}${video?"":"?preview=1"}`,{blob:true,signal:abort.signal}).then(file=>{
      if(abort.signal.aborted)return;
      if(!file.type.startsWith(video?'video/':'image/'))throw new Error('Unexpected media type');
      url=URL.createObjectURL(file);setMediaState({key:mediaKey,src:url,error:''});
    }).catch(e=>{if(!abort.signal.aborted)setMediaState({key:mediaKey,src:'',error:e.message});});
    return()=>{abort.abort();if(url)URL.revokeObjectURL(url);};
  },[id,mediaKey,status.statusType,video]);
  useEffect(()=>{
    if(own||!ready||sentView.current||!active(status))return;
    const abort=new AbortController();
    api(`/${id}/view`,{method:'POST',signal:abort.signal}).then(()=>{
      if(!abort.signal.aborted){sentView.current=true;viewedRef.current(id);}
    }).catch(e=>{if(!abort.signal.aborted)setNotice(`View not recorded: ${e.message}`);});
    return()=>abort.abort();
  },[id,own,ready,status,attempt]);
  const held=paused||focused||!!reply||!!viewers||busy||viewerBusy||!!error;
  useEffect(()=>{
    if(video||!ready||held)return;
    const timer=setInterval(()=>{if(!document.hidden)setProgress(p=>Math.min(100,p+1.25));},100);
    return()=>clearInterval(timer);
  },[video,ready,held]);
  useEffect(()=>{if(!video&&progress>=100&&!held)nextRef.current();},[video,progress,held]);
  useEffect(()=>{if(video&&held)videoRef.current?.pause();},[video,held]);
  useEffect(()=>{
    const change=()=>{if(document.hidden)videoRef.current?.pause();};
    document.addEventListener('visibilitychange',change);return()=>document.removeEventListener('visibilitychange',change);
  },[]);
  const loadViewers=async(page=1)=>{
    if(viewerAbort.current)return;
    const abort=new AbortController();viewerAbort.current=abort;
    setViewerBusy(true);setNotice('');
    try{const r=await api(`/${id}/viewers?page=${page}`,{signal:abort.signal});if(!mounted.current||abort.signal.aborted)return;
      setViewCount(r.viewCount);setViewers(prev=>({items:page===1?r.data:[...(prev?.items||[]),...r.data],page:r.page,hasMore:r.hasMore}));
    }catch(e){if(mounted.current&&!abort.signal.aborted)setNotice(e.message);}finally{if(viewerAbort.current===abort){viewerAbort.current=null;if(mounted.current)setViewerBusy(false);}}
  };
  const sendReply=async e=>{
    e.preventDefault();if(busy||!reply.trim())return;setBusy(true);setNotice('');
    try{await api(`/${id}/reply`,{method:'POST',body:{text:reply.trim()}});if(mounted.current){setReply('');setNotice('Reply sent to personal chat.');setPaused(true);}}
    catch(e){if(mounted.current)setNotice(e.message);}finally{if(mounted.current)setBusy(false);}
  };
  const remove=async()=>{
    if(busy||!window.confirm('Delete this status for everyone?'))return;setBusy(true);setNotice('');
    try{await api(`/${id}`,{method:'DELETE'});onDeleted(id);}catch(e){if(mounted.current)setNotice(e.message);}finally{if(mounted.current)setBusy(false);}
  };
  const style={backgroundColor:status.backgroundColor||'#075e54',color:status.textColor||'#fff',fontWeight:status.fontStyle==='bold'?700:400,fontStyle:status.fontStyle==='italic'?'italic':'normal',fontFamily:['serif','monospace'].includes(status.fontStyle)?status.fontStyle:undefined};
  return <section className="mc-status-view" aria-label="Status viewer">
    <div className="mc-status-progress" aria-label={`Status ${index+1} of ${total}`}>
      {Array.from({length:total},(_,i)=><span key={i}><i style={{width:`${i<index?100:i===index?progress:0}%`}}/></span>)}
    </div>
    <header className="mc-status-view-head"><button onClick={onClose} aria-label="Close story">←</button><div><strong>{own?'My status':status.user?.name||'Contact'}</strong><small>{dateLabel(status.createdAt)}</small></div><span>{index+1}/{total}</span>{!video&&<button onClick={()=>setPaused(p=>!p)}>{paused?'Resume':'Pause'}</button>}</header>
    <div className="mc-status-stage" style={status.statusType==='text'?style:undefined}>
      {status.statusType==='text'?<div className="mc-status-text-story">{status.text}</div>:error?<div role="alert">{error}<button onClick={()=>setAttempt(a=>a+1)}>Retry media</button></div>:!src?<span>Loading private media…</span>:video?<video ref={videoRef} src={src} controls playsInline autoPlay onPlaying={()=>setReadyKey(mediaKey)} onTimeUpdate={e=>{const v=e.currentTarget;setProgress(v.duration?Math.min(100,v.currentTime/v.duration*100):0);}} onEnded={()=>{if(!held)nextRef.current();}} onError={()=>setMediaState({key:mediaKey,src:'',error:'Video could not be played. Try another format.'})}/>:<img src={src} alt="Status photo" onLoad={()=>setReadyKey(mediaKey)} onError={()=>setMediaState({key:mediaKey,src:'',error:'Photo could not be displayed.'})}/>}
    </div>
    {status.statusType!=='text'&&status.text&&<p className="mc-status-caption">{status.text}</p>}
    <div className="mc-status-nav"><button disabled={index===0||busy} onClick={onPrev}>‹ Previous</button><button disabled={busy} onClick={onNext}>{index+1===total?'Finish':'Next ›'}</button></div>
    {notice&&<p className="mc-status-notice" role="status">{notice}</p>}
    {own?<div className="mc-status-owner-actions"><button disabled={viewerBusy||busy} onClick={()=>loadViewers()}>👁 {viewCount} views</button><button className="mc-status-danger" disabled={busy} onClick={remove}>Delete status</button></div>:<form className="mc-status-reply" onSubmit={sendReply}><input value={reply} onChange={e=>setReply(e.target.value)} onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)} maxLength={1000} placeholder="Reply to status…" aria-label="Reply to status"/><button disabled={busy||!reply.trim()} type="submit">Send</button></form>}
    {viewers&&<div className="mc-status-viewers"><div className="mc-status-row"><strong>Viewed by {viewCount}</strong><button onClick={()=>setViewers(null)}>Close</button></div>{!viewers.items.length&&<p>No views yet.</p>}{viewers.items.map(v=><div className="mc-status-row" key={idOf(v.user)}><span>{v.user?.name||'Unavailable user'}</span><small>{dateLabel(v.viewedAt)}</small></div>)}{viewers.hasMore&&<button disabled={viewerBusy} onClick={()=>loadViewers(viewers.page+1)}>Load more</button>}</div>}
  </section>;
}

function Composer({mode,privacy,onPosted,onBack}) {
  const [text,setText]=useState('');const [bg,setBg]=useState(COLORS[0]);const [fg,setFg]=useState('#ffffff');const [font,setFont]=useState('normal');
  const [file,setFile]=useState(null);const [error,setError]=useState('');const [busy,setBusy]=useState(false);
  const url=useObjectUrl(file);const media=mode==='media';const isVideo=file?.type.startsWith('video/');
  const [duration,setDuration]=useState(null);
  const choose=e=>{const f=e.target.files?.[0];setFile(null);setDuration(null);setError('');if(!f)return;if(!MEDIA_TYPES.includes(f.type)||f.size>MAX_BYTES){setError('Choose JPG, PNG, WEBP, GIF, MP4 or WEBM up to 10 MB.');return;}setFile(f);};
  const submit=async e=>{e.preventDefault();if(busy)return;setError('');if(media&&(!file||(isVideo&&(!Number.isFinite(duration)||duration<=0||duration>30)))){setError('Choose a valid photo or a video up to 30 seconds.');return;}if(!media&&!text.trim())return;
    setBusy(true);try{let body;if(media){body=new FormData();body.append('file',file);body.append('text',text.trim());}else{body={text:text.trim(),backgroundColor:bg,textColor:fg,fontStyle:font};}const r=await api(media?'/media':'/text',{method:'POST',body});onPosted(r.data);}catch(e){setError(e.message);}finally{setBusy(false);}
  };
  return <form className="mc-status-form" onSubmit={submit}><div className="mc-status-row"><h3>{media?'Photo / video status':'Text status'}</h3><button type="button" disabled={busy} onClick={onBack}>Back</button></div>
    {media?<><label>Choose photo or video<input type="file" accept={MEDIA_TYPES.join(',')} onChange={choose} disabled={busy}/></label>{url&&(isVideo?<video key={url} src={url} controls preload="metadata" onLoadedMetadata={e=>setDuration(e.currentTarget.duration)} onError={()=>{setDuration(null);setError('Video preview unavailable.');}}/>:<img src={url} alt="Upload preview"/>)}{isVideo&&duration!==null&&<small>Duration: {Math.round(duration)} seconds (maximum 30)</small>}</>:<div className="mc-status-compose-preview" style={{background:bg,color:fg,fontWeight:font==='bold'?700:400,fontStyle:font==='italic'?'italic':'normal',fontFamily:['serif','monospace'].includes(font)?font:undefined}}>{text||'Type your status'}</div>}
    <label>{media?'Caption':'Status text'}<textarea maxLength={1000} value={text} onChange={e=>setText(e.target.value)} disabled={busy} rows={3}/></label>
    {!media&&<><div className="mc-status-colors">{COLORS.map(c=><button type="button" key={c} style={{background:c}} aria-label={`Background ${c}`} aria-pressed={bg===c} onClick={()=>setBg(c)}>{bg===c?'✓':''}</button>)}</div><label>Text color <input type="color" value={fg} onChange={e=>setFg(e.target.value)}/></label><label>Font<select value={font} onChange={e=>setFont(e.target.value)}>{['normal','bold','italic','serif','monospace'].map(f=><option key={f}>{f}</option>)}</select></label></>}
    <small>Audience: {privacyLabel[privacy?.privacy]||'Saved server preference'} · Expires in 24 hours</small>{error&&<p role="alert" className="mc-status-error">{error}</p>}
    <button className="mc-status-primary" type="submit" disabled={busy||(media?!file||(isVideo&&(!Number.isFinite(duration)||duration<=0||duration>30)):!text.trim())}>{busy?'Posting…':'Post status'}</button>
  </form>;
}

function PrivacyEditor({onBack,onSaved}) {
  const [contacts,setContacts]=useState([]);const [mode,setMode]=useState('contacts');const [excluded,setExcluded]=useState([]);const [allowed,setAllowed]=useState([]);const [error,setError]=useState('');const [loading,setLoading]=useState(true);const [saving,setSaving]=useState(false);const [loaded,setLoaded]=useState(false);
  useEffect(()=>{const abort=new AbortController();Promise.all([api('/privacy',{signal:abort.signal}),api('/contacts',{signal:abort.signal})]).then(([p,c])=>{setMode(p.data.privacy);setExcluded(p.data.excludedUsers||[]);setAllowed(p.data.allowedUsers||[]);setContacts(c.data||[]);setLoaded(true);}).catch(e=>{if(!abort.signal.aborted)setError(e.message);}).finally(()=>{if(!abort.signal.aborted)setLoading(false);});return()=>abort.abort();},[]);
  const selected=mode==='except'?excluded:allowed;const setSelected=mode==='except'?setExcluded:setAllowed;
  const save=async e=>{e.preventDefault();setSaving(true);setError('');try{const r=await api('/privacy',{method:'PATCH',body:{privacy:mode,excludedUsers:mode==='except'?excluded:[],allowedUsers:mode==='only'?allowed:[]}});onSaved(r.data);}catch(e){setError(e.message);}finally{setSaving(false);}};
  return <form className="mc-status-form" onSubmit={save}><div className="mc-status-row"><h3>Status privacy</h3><button type="button" onClick={onBack} disabled={saving}>Back</button></div>{loading?<p>Loading privacy…</p>:<><fieldset disabled={saving}><legend>Who can see future statuses?</legend>{Object.entries(privacyLabel).map(([key,label])=><label className="mc-status-option" key={key}><input type="radio" name="status-privacy" checked={mode===key} onChange={()=>setMode(key)}/>{label}</label>)}</fieldset>{mode!=='contacts'&&<fieldset disabled={saving}><legend>{mode==='except'?'Exclude contacts':'Share only with'} ({selected.length})</legend>{contacts.length===0&&<p>No eligible contacts. Exchange messages in both directions first.</p>}{contacts.map(c=>{const id=idOf(c);return <label className="mc-status-option" key={id}><input type="checkbox" checked={selected.includes(id)} onChange={e=>setSelected(old=>e.target.checked?[...old,id]:old.filter(v=>v!==id))}/>{c.name}</label>;})}{selected.filter(id=>!contacts.some(c=>idOf(c)===id)).map(id=><label className="mc-status-option" key={id}><input type="checkbox" checked onChange={()=>setSelected(old=>old.filter(v=>v!==id))}/>Unavailable contact (uncheck to remove)</label>)}</fieldset>}<small>Applies to future statuses only. Blocked users cannot view your status.</small><button className="mc-status-primary" disabled={saving||!loaded||(mode==='only'&&!allowed.length)}>{saving?'Saving…':'Save privacy'}</button></>}{error&&<p role="alert" className="mc-status-error">{error}</p>}</form>;
}

export default function StatusPanel({user,socket,onClose}) {
  const [mine,setMine]=useState([]);const [feed,setFeed]=useState([]);const [privacy,setPrivacy]=useState(defaults);
  const [privacyReady,setPrivacyReady]=useState(false);
  const [screen,setScreen]=useState('list');const [story,setStory]=useState(null);const [loading,setLoading]=useState(true);const [error,setError]=useState('');const [notice,setNotice]=useState('');
  const seq=useRef(0);const pending=useRef(null);const seen=useRef(new Set());const currentId=idOf(user);
  const refresh=useCallback(async()=>{
    const turn=++seq.current;pending.current?.abort();const abort=new AbortController();pending.current=abort;
    try{const [a,b,p]=await Promise.all([api('/my',{signal:abort.signal}),api('/feed',{signal:abort.signal}),api('/privacy',{signal:abort.signal})]);if(turn!==seq.current)return;setMine((a.data||[]).filter(active));setFeed((b.data||[]).filter(active).map(s=>({...s,hasViewed:s.hasViewed||seen.current.has(idOf(s))})));setPrivacy(p.data);setPrivacyReady(true);setError('');}
    catch(e){if(turn===seq.current&&!abort.signal.aborted){setError(e.message);setFeed([]);setPrivacyReady(false);}}
    finally{if(turn===seq.current)setLoading(false);}
  },[]);
  useEffect(()=>{const seqRef=seq;const init=setTimeout(()=>{void refresh();},0);const timer=setInterval(()=>{if(!document.hidden)refresh();},30000);const focus=()=>{if(!document.hidden)refresh();};document.addEventListener('visibilitychange',focus);socket?.on('status_deleted',refresh);socket?.on('contact_privacy_changed',refresh);socket?.on('connect',refresh);return()=>{clearTimeout(init);++seqRef.current;pending.current?.abort();clearInterval(timer);document.removeEventListener('visibilitychange',focus);socket?.off('status_deleted',refresh);socket?.off('contact_privacy_changed',refresh);socket?.off('connect',refresh);};},[refresh,socket]);
  // Schedule only the next expiry; no per-second scan of every status.
  useEffect(()=>{
    const prune=old=>old.some(s=>!active(s))?old.filter(active):old;
    const check=()=>{setMine(prune);setFeed(prune);};
    let deadline=Infinity;
    for(const s of [...mine,...feed]){
      const expires=Date.parse(s.expiresAt);
      if(Number.isFinite(expires))deadline=Math.min(deadline,expires);
    }
    const timer=Number.isFinite(deadline)?setTimeout(check,Math.max(0,deadline-Date.now()+10)):null;
    document.addEventListener('visibilitychange',check);
    return()=>{if(timer!==null)clearTimeout(timer);document.removeEventListener('visibilitychange',check);};
  },[mine,feed]);
  // Keep only view deduplication IDs for statuses still present in the feed.
  useEffect(()=>{const current=new Set(feed.map(idOf));for(const id of seen.current)if(!current.has(id))seen.current.delete(id);},[feed]);
  const groups=useMemo(()=>{const map=new Map();for(const s of feed){const uid=idOf(s.user);if(!map.has(uid))map.set(uid,{id:uid,name:s.user?.name||'Contact',items:[]});map.get(uid).items.push(s);}return [...map.values()].map(g=>({...g,items:g.items.sort(oldest)}));},[feed]);
  const groupItems=story?.owner?mine.slice().sort(oldest):groups.find(g=>g.id===story?.userId)?.items||[];
  const index=groupItems.findIndex(s=>idOf(s)===story?.statusId);const selected=groupItems[index];
  const closeStory=()=>{setStory(null);setScreen('list');};
  useEffect(()=>{if(screen!=='story'||selected)return;const t=setTimeout(()=>{setStory(null);setScreen('list');setNotice('Status expired or is no longer available.');},0);return()=>clearTimeout(t);},[screen,selected]);
  const open=(items,owner,uid)=>{const sorted=items.slice().sort(oldest);const s=(!owner&&sorted.find(x=>!x.hasViewed))||sorted[0];if(s){setStory({owner,userId:uid,statusId:idOf(s)});setScreen('story');setNotice('');}};
  const step=delta=>{const next=groupItems[index+delta];if(next)setStory(old=>({...old,statusId:idOf(next)}));else if(delta>0)closeStory();};
  const mark=id=>{seen.current.add(id);setFeed(old=>old.map(s=>idOf(s)===id?{...s,hasViewed:true}:s));};
  const deleted=id=>{++seq.current;pending.current?.abort();setMine(old=>old.filter(s=>idOf(s)!==id));closeStory();setNotice('Status deleted.');refresh();};
  return <div className="mc-status-overlay" role="dialog" aria-modal="true" aria-label="Man Chat status"><div className="mc-status-shell">
    {screen==='story'&&selected?<StoryViewer key={idOf(selected)} status={selected} own={story.owner} index={index} total={groupItems.length} onNext={()=>step(1)} onPrev={()=>step(-1)} onClose={closeStory} onViewed={mark} onDeleted={deleted}/>:<><header className="mc-status-header"><div><strong>Updates</strong><small>Man Chat · 24-hour status</small></div><button onClick={onClose} aria-label="Close status panel">✕</button></header>
    <main className="mc-status-content">{screen==='text'||screen==='media'?<Composer key={screen} mode={screen} privacy={privacy} onBack={()=>setScreen('list')} onPosted={s=>{++seq.current;pending.current?.abort();setMine(old=>[s,...old.filter(x=>idOf(x)!==idOf(s))]);setScreen('list');setNotice('Status posted.');refresh();}}/>:screen==='privacy'?<PrivacyEditor onBack={()=>setScreen('list')} onSaved={p=>{setPrivacy(p);setPrivacyReady(true);setScreen('list');setNotice('Privacy saved.');refresh();}}/>:<>
      <div className="mc-status-row"><h3>My status</h3><button onClick={refresh}>Refresh</button></div>{notice&&<p role="status" className="mc-status-notice">{notice}</p>}{error&&<p role="alert" className="mc-status-error">{error}</p>}
      <button className="mc-status-person" disabled={!mine.length} onClick={()=>open(mine,true,currentId)}><span className="mc-status-avatar">{(user?.name||'Me')[0].toUpperCase()}</span><span><strong>My status</strong><small>{mine.length?`${mine.length} active update(s) · tap to view`:'No active status'}</small></span></button>
      <div className="mc-status-actions"><button disabled={!privacyReady} onClick={()=>setScreen('text')}>✎ Text</button><button disabled={!privacyReady} onClick={()=>setScreen('media')}>＋ Photo / video</button><button onClick={()=>setScreen('privacy')}>Privacy</button></div>
      <small>Audience: {privacyReady?privacyLabel[privacy.privacy]:'Checking saved privacy…'}</small>
      {['Recent updates','Viewed updates'].map((label,k)=><section key={label}><h3>{label}</h3>{groups.filter(g=>Number(g.items.every(s=>s.hasViewed))===k).map(g=><button className="mc-status-person" key={g.id} onClick={()=>open(g.items,false,g.id)}><span className={`mc-status-avatar ${k?'mc-status-seen':''}`}>{g.name[0].toUpperCase()}</span><span><strong>{g.name}</strong><small>{g.items.length} update(s) · {dateLabel(g.items.at(-1).createdAt)}</small></span></button>)}{!loading&&!groups.some(g=>Number(g.items.every(s=>s.hasViewed))===k)&&<small>No {k?'viewed':'new'} updates.</small>}</section>)}
      {loading&&<p>Loading statuses…</p>}<p className="mc-status-hint">Only eligible contacts you have exchanged messages with in both directions appear here.</p>
    </>}</main></>}
  </div></div>;
}
