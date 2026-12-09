import {useEffect,useState} from 'react';
import {fetchVideoHistory,filterVideoHistory,mergeVideoHistory,formatVideoDuration} from '../utils/groupVideoHistory.mjs';
import './GroupVideoHistory.css';
const API=import.meta.env.VITE_API_URL||'http://localhost:5000';
export default function GroupVideoHistory(props){return <History key={`${props.groupId}:${props.userId}`} {...props}/>;}
function History({groupId,userId,groupName,onClose}){
  const [rows,setRows]=useState([]),[filter,setFilter]=useState('All'),[page,setPage]=useState(1),[more,setMore]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
  useEffect(()=>{
    const controller=new AbortController(),token=localStorage.getItem('token');
    const current=()=>!controller.signal.aborted&&localStorage.getItem('token')===token;
    fetchVideoHistory({api:API,groupId,userId,token,page,signal:controller.signal}).then(result=>{
      if(!current())return;setRows(old=>page===1?result.rows:mergeVideoHistory(old,result.rows));setMore(result.hasMore);setError('');
    }).catch(e=>{if(current()){setRows([]);setMore(false);setError(e.message);}}).finally(()=>{if(current())setLoading(false);});
    return()=>controller.abort();
  },[groupId,userId,page,refresh]);
  const visible=filterVideoHistory(rows,filter);
  function reload(){setRows([]);setMore(false);setError('');setLoading(true);setPage(1);setRefresh(x=>x+1);}
  return <section className="gvh-panel" aria-label="Group video call history">
    <header><strong>{groupName||'Group'} · Video history</strong><button type="button" onClick={reload}>Refresh</button><button type="button" onClick={onClose}>Close</button></header>
    <div className="gvh-filters">{['All','Missed','Rejected','Incoming','Outgoing'].map(f=><button type="button" key={f} aria-pressed={filter===f} onClick={()=>setFilter(f)}>{f}</button>)}</div>
    {error&&<p role="alert">{error}</p>}{loading&&<p role="status">Loading video calls…</p>}
    {!loading&&!error&&!visible.length&&<p>No matching video calls on loaded pages.</p>}
    <div className="gvh-list">{visible.map(r=><article key={r.id} className={['Missed','Rejected','Failed'].includes(r.status)?'gvh-missed':''}><strong>{r.direction==='Outgoing'?'↗':'↙'} {r.direction} video call · {r.status}</strong><small>{r.startedAt?new Date(r.startedAt).toLocaleString():''} · {r.participants} invited/host</small><small>{r.connected?'Group duration: '+formatVideoDuration(r.seconds):'You did not connect'}</small></article>)}</div>
    {more&&<button type="button" disabled={loading} onClick={()=>{setLoading(true);setPage(p=>p+1);}}>Load older calls</button>}
  </section>;
}
