// Participant membership and media connectivity are distinct. Silence is not proof of mute.
export function participantStatus(p,userId,muted,peerState,hasAudio,speaking){
  if(p.status!=='joined')return {label:({invited:'Ringing…',declined:'Declined',missed:'Missed',left:'Left'})[p.status]||'Unavailable',tone:'idle'};
  if(p.user===userId)return muted?{label:'You · Muted',tone:'idle'}:speaking?{label:'You · Speaking',tone:'speaking'}:{label:'You · Joined',tone:'connected'};
  if(peerState==='failed')return {label:'Connection failed',tone:'error'};
  if(peerState==='disconnected'||peerState==='closed')return {label:'Disconnected',tone:'error'};
  if(peerState==='connected'&&hasAudio)return speaking?{label:'Speaking',tone:'speaking'}:{label:'Connected',tone:'connected'};
  return {label:'Connecting audio…',tone:'idle'};
}
export function audioRms(samples){let sum=0;for(const v of samples)sum+=v*v;return samples.length?Math.sqrt(sum/samples.length):0;}
// Read-only audio analysis: never connects to speakers or owns/stops any tracks.
export function createGroupSpeakingMonitor({onChange,AudioContextClass=globalThis.AudioContext||globalThis.webkitAudioContext,now=()=>Date.now(),schedule=setInterval,cancel=clearInterval}={}){
  let context=null,timer=null,closed=false,last={},nodes=new Map();
  const emit=next=>{if(Object.keys(last).length!==Object.keys(next).length||Object.keys(next).some(id=>!last[id])){last=next;onChange(next);}};
  function remove(id){const n=nodes.get(id);if(!n)return;try{n.source.disconnect();n.analyser.disconnect();}catch{ /* ignore */ }nodes.delete(id);}
  function sample(){if(closed)return;const next={};if(context?.state==='running')for(const [id,n] of nodes){
    const track=n.stream.getAudioTracks()[0];if(!track||track.readyState!=='live'||!track.enabled||track.muted){n.until=0;continue;}
    try{n.analyser.getFloatTimeDomainData(n.buffer);if(audioRms(n.buffer)>=0.025)n.until=now()+450;if(n.until>now())next[id]=true;}catch{n.until=0;}
  }emit(next);}
  function sync(streams){if(closed||!AudioContextClass)return;
    for(const [id,n] of nodes)if(streams[id]!==n.stream||streams[id]?.getAudioTracks()[0]!==n.track)remove(id);
    const entries=Object.entries(streams).filter(([,s])=>s?.getAudioTracks().some(t=>t.readyState==='live'));
    if(entries.length&&!context){try{context=new AudioContextClass();}catch{return;}}
    for(const [id,stream] of entries){if(nodes.has(id))continue;let source,analyser;try{source=context.createMediaStreamSource(stream);analyser=context.createAnalyser();analyser.fftSize=1024;source.connect(analyser);nodes.set(id,{source,analyser,stream,track:stream.getAudioTracks()[0],buffer:new Float32Array(analyser.fftSize),until:0});}catch{try{source?.disconnect();analyser?.disconnect();}catch{ /* ignore */ }}}
    if(nodes.size&&timer===null)timer=schedule(sample,150);
    if(!nodes.size&&timer!==null){cancel(timer);timer=null;}sample();
  }
  function resume(){if(!closed&&context?.state==='suspended'){try{Promise.resolve(context.resume()).catch(()=>{});}catch{ /* ignore */ }}}
  function close(){if(closed)return;closed=true;if(timer!==null)cancel(timer);timer=null;for(const id of nodes.keys())remove(id);if(context){try{Promise.resolve(context.close()).catch(()=>{});}catch{ /* ignore */ }}context=null;last={};}
  return {sync,resume,close};
}
