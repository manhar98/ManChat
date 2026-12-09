import { createGroupVoiceMesh } from '../src/utils/groupVoiceWebRTC.js';
const ids=Array.from({length:4},(_,i)=>(i+1).toString(16).padStart(24,'0'));
const callId='a'.repeat(24);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const waitFor=async(fn,message,ms=15000)=>{const deadline=Date.now()+ms;while(Date.now()<deadline){if(fn())return;await sleep(100);}throw new Error(message);};
// Real RTCPeerConnection, synthetic audio, simulated Socket.IO transport.
// No live server or TURN test; audio is analyzed silently to avoid feedback.
export async function runGroupVoiceLoopback(log=()=>{}) {
 const ctx=new AudioContext(), meshes=new Map(), tracks=new Map(), oscillators=[], analysers=new Map(), errors=[], pairs=new Map();
 const statuses=Object.fromEntries(ids.map(id=>[id,'invited']));
 const snapshot=()=>({callId,status:'active',participants:ids.map(user=>({user,status:statuses[user]}))});
 let passed=0;
 const check=(condition,name)=>{if(!condition)throw new Error(name);passed++;log(`PASS ${name}`);};
 const socket=id=>({connected:true,on(){},off(){},timeout(){return this;},emit(event,data,ack){
   const target=data.targetId,key=[id,target].sort().join(':'),p=pairs.get(key)||{offer:false,answer:false};
   if(event!=='group_call_signal'||data.callId!==callId||statuses[id]!=='joined'||statuses[target]!=='joined'||!meshes.has(target))return ack(null,{success:false,message:'Invalid target'});
   if(data.signal.type==='offer'){if(id>target||p.offer)return ack(null,{success:false,message:'Invalid offer'});p.offer=true;}
   if(data.signal.type==='answer'){if(id<target||!p.offer||p.answer)return ack(null,{success:false,message:'Invalid answer'});p.answer=true;}
   pairs.set(key,p);setTimeout(()=>{meshes.get(target)?.handleSignal({callId,senderId:id,signal:data.signal});},0);ack(null,{success:true});
 }});
 const updateAll=()=>{for(const [id,m] of meshes)if(statuses[id]==='joined')m.updateParticipants(snapshot());};
 const join=id=>{
   const dest=ctx.createMediaStreamDestination(),osc=ctx.createOscillator(),gain=ctx.createGain();gain.gain.value=.2;osc.frequency.value=350+ids.indexOf(id)*100;osc.connect(gain).connect(dest);osc.start();oscillators.push(osc);
   const track=dest.stream.getAudioTracks()[0];tracks.set(id,track);statuses[id]='joined';
   const m=createGroupVoiceMesh({socket:socket(id),callId,userId:id,localStream:dest.stream,iceServers:[],onError:(e,peer)=>errors.push(`${id.slice(-1)} -> ${peer?.slice(-1)}: ${e.message}`),onRemoteStream:(peer,stream)=>{
     const key=`${id}:${peer}`,old=analysers.get(key);if(old){old.source.disconnect();old.analyser.disconnect();analysers.delete(key);}if(!stream)return;
     const source=ctx.createMediaStreamSource(stream),analyser=ctx.createAnalyser();analyser.fftSize=256;source.connect(analyser);analysers.set(key,{source,analyser});
   }});meshes.set(id,m);updateAll();return m;
 };
 const levels=()=>Object.fromEntries([...analysers].map(([key,{analyser}])=>{const arr=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(arr);return [key,Math.sqrt(arr.reduce((a,b)=>a+b*b,0)/arr.length)];}));
 const allConnected=n=>[...meshes].filter(([id])=>statuses[id]==='joined').every(([,m])=>m.getPeerCount()===n-1&&Object.values(m.getPeerStates()).filter(s=>s==='connected').length===n-1);
 try {
   await ctx.resume();const a=join(ids[0]);check(a.getPeerCount()===0,'Invited users have no media connection');join(ids[1]);await waitFor(()=>allConnected(2),'Two peers did not connect');check(true,'Two-way connection');
   join(ids[2]);join(ids[3]);await waitFor(()=>allConnected(4),'Four peers did not connect');check(pairs.size===6&&[...pairs.values()].every(p=>p.offer&&p.answer),'Four users / six negotiated peer pairs');
   await waitFor(()=>Object.values(levels()).length===12&&Object.values(levels()).every(v=>v>.001),'Audio was not detected on all twelve directions');check(true,'All twelve directed audio streams contain audio');
   a.setMuted(true);await waitFor(()=>Object.entries(levels()).filter(([k])=>k.endsWith(':'+ids[0])).every(([,v])=>v<.001),'Muted audio still detected');check(!tracks.get(ids[0]).enabled&&allConnected(4),'Mute affects all outgoing audio without disconnect');
   a.setMuted(false);await waitFor(()=>Object.entries(levels()).filter(([k])=>k.endsWith(':'+ids[0])).every(([,v])=>v>.001),'Unmute did not restore audio');check(tracks.get(ids[0]).enabled,'Unmute restores shared microphone');
   statuses[ids[3]]='left';meshes.get(ids[3]).close();updateAll();await waitFor(()=>allConnected(3),'Remaining peers disconnected');check(tracks.get(ids[3]).readyState==='ended'&&[...ids.slice(0,3)].every(id=>tracks.get(id).readyState==='live'),'Leave closes only departing connections and microphone');
   for(const m of meshes.values())m.close();check([...tracks.values()].every(t=>t.readyState==='ended')&&[...meshes.values()].every(m=>m.isClosed()&&m.getPeerCount()===0)&&analysers.size===0,'End cleans all peers, tracks and remote streams');
   if(errors.length)throw new Error(errors.join('\n'));return passed;
 } finally {for(const m of meshes.values())m.close();for(const osc of oscillators)try{osc.stop();}catch{ /* ignore */ } await ctx.close();}
}
