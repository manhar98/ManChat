const EVENT = 'group_video_call_signal';
const validId = id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id);
export function stopGroupVideoStream(stream) {
  for (const track of stream?.getTracks() || []) track.stop();
}
export async function acquireGroupVideoStream({ signal, mediaDevices = globalThis.navigator?.mediaDevices } = {}) {
  if (signal?.aborted) throw new Error('Media request cancelled');
  if (!mediaDevices?.getUserMedia) throw new Error('Camera requires HTTPS or localhost');
  const stream = await mediaDevices.getUserMedia({audio:true,video:{width:{ideal:640},height:{ideal:480},frameRate:{ideal:24,max:30}}});
  if (signal?.aborted || !stream.getAudioTracks().length || !stream.getVideoTracks().length) {
    stopGroupVideoStream(stream); throw new Error('Camera or microphone unavailable');
  }
  return stream;
}
export function setGroupVideoMuted(stream, muted) { for(const t of stream.getAudioTracks()) t.enabled = !muted; }
export function setGroupVideoCamera(stream, enabled) { for(const t of stream.getVideoTracks()) t.enabled = enabled; }
export function createGroupVideoMesh({socket,callId,userId,localStream,iceServers=[],iceTransportPolicy='all', onRemoteStream=()=>{},onPeerState=()=>{},onError=()=>{},onClosed=()=>{}, PeerConnection=globalThis.RTCPeerConnection, Stream=globalThis.MediaStream}) {
  if(!validId(callId)||!validId(userId)||!localStream||!PeerConnection||!Stream) throw new Error('Invalid mesh configuration');
  const peers=new Map(), pending=new Map(); let closed=false, initialized=false, switching=false, deferred=null;
  function report(e){if(!closed)onError(e instanceof Error?e:new Error(String(e)));}
  function send(id, signal){return new Promise((resolve,reject)=>{
    if(closed||!socket.connected)return reject(new Error('Signaling disconnected'));
    socket.timeout(10000).emit(EVENT,{callId,targetId:id,signal},(err,r)=>err||!r?.success?reject(new Error(r?.message||'Signaling timeout')):resolve(r));
  });}
  function current(p){return !closed&&peers.get(p.id)===p;}
  function queue(p,fn){p.queue=p.queue.then(async()=>{if(current(p))await fn();}).catch(e=>{if(current(p))report(e);});return p.queue;}
  function remove(id){const p=peers.get(id);pending.delete(id);if(!p)return;peers.delete(id);p.pc.ontrack=p.pc.onicecandidate=p.pc.onconnectionstatechange=null;p.pc.close();onRemoteStream(id,null);onPeerState(id,null);}
  function close(reason='closed'){if(closed)return;closed=true;socket.off(EVENT,receive);socket.off('disconnect',disconnect);socket.off('group_video_call_ended',ended);socket.off('group_video_call_removed',ended);for(const id of [...peers.keys()])remove(id);pending.clear();onClosed(reason);}
  function disconnect(){close('disconnected');}
  function ended(data){if(data?.callId===callId)close('call_ended');}
  function create(id,epoch){const pc=new PeerConnection({iceServers,iceTransportPolicy});const p={id,epoch,pc,queue:Promise.resolve(),ice:[],out:[],sentDescription:false,remote:new Stream()};peers.set(id,p);
    for(const track of localStream.getTracks())pc.addTrack(track,localStream);
    pc.ontrack=e=>{if(!current(p))return;if(!p.remote.getTracks().some(t=>t.id===e.track.id))p.remote.addTrack(e.track);onRemoteStream(id,p.remote);};
    pc.onconnectionstatechange=()=>{if(!current(p))return;onPeerState(id,pc.connectionState);if(pc.connectionState==='failed')report(new Error('Video connection failed. Leave and rejoin the call; check network or TURN settings.'));};
    pc.onicecandidate=e=>{if(!current(p)||!e.candidate)return;const candidate=e.candidate.toJSON?e.candidate.toJSON():e.candidate;if(!p.sentDescription){if(p.out.length<512)p.out.push(candidate);return;}queue(p,()=>send(id,{type:'ice',candidate}));};
    return p;
  }
  async function description(p,type){const d=type==='offer'?await p.pc.createOffer():await p.pc.createAnswer();if(!current(p))return;await p.pc.setLocalDescription(d);if(!current(p))return;await send(p.id,{type,sdp:p.pc.localDescription.sdp});if(!current(p))return;p.sentDescription=true;for(const candidate of p.out.splice(0)){if(!current(p))return;await send(p.id,{type:'ice',candidate});}}
  function apply(p,s){return queue(p,async()=>{if(s.type==='ice'){if(!s.candidate)return;if(!p.pc.remoteDescription){if(p.ice.length<512)p.ice.push(s.candidate);}else await p.pc.addIceCandidate(s.candidate);return;}
    if(!['offer','answer'].includes(s.type)||typeof s.sdp!=='string')return;
    if(s.type==='offer'&&p.id>userId||s.type==='answer'&&p.id<userId||p.pc.remoteDescription)return;
    await p.pc.setRemoteDescription({type:s.type,sdp:s.sdp});if(!current(p))return;
    for(const c of p.ice.splice(0))await p.pc.addIceCandidate(c);
    if(s.type==='offer')await description(p,'answer');});}
  function receive(data){if(closed||data?.callId!==callId||!validId(data.senderId)||data.senderId===userId||!data.signal)return;const p=peers.get(data.senderId);if(p){apply(p,data.signal);return;}
    if(!pending.has(data.senderId)&&pending.size>=4)return;const list=pending.get(data.senderId)||[];if(list.length<64)list.push(data.signal);pending.set(data.senderId,list);}
  function updateParticipants(snapshot){if(closed||snapshot?.callId!==callId)return;if(switching&&snapshot.status==='active'&&snapshot.participants?.some(x=>String(x.user)===userId&&x.status==='joined')){deferred=snapshot;for(const [id,p] of peers)if(!snapshot.participants.some(x=>String(x.user)===id&&x.status==='joined'&&String(x.joinedAt||'')===p.epoch))remove(id);return;}if(snapshot.status!=='active'){close('call_ended');return;}const rows=snapshot.participants||[];if(!rows.some(x=>String(x.user)===userId&&x.status==='joined')){close('not_joined');return;}
    const joined=new Map(rows.filter(x=>x.status==='joined'&&String(x.user)!==userId&&validId(String(x.user))).map(x=>[String(x.user),String(x.joinedAt||'')]));if(joined.size>3){report(new Error('Too many video participants'));close('participant_limit');return;}
    for(const [id,p] of peers)if(!joined.has(id)||joined.get(id)!==p.epoch)remove(id);
    for(const [id,epoch] of joined){if(peers.has(id))continue;const p=create(id,epoch);if(userId<id)queue(p,()=>description(p,'offer'));for(const s of pending.get(id)||[])apply(p,s);pending.delete(id);}
    if(initialized)for(const id of pending.keys())if(!rows.some(x=>String(x.user)===id&&['joined','invited','left'].includes(x.status)))pending.delete(id);initialized=true;
  }
  async function replaceLocalTrack(kind, next, {keepOld=false}={}){
    if(closed||switching||next.kind!==kind||next.readyState==='ended')throw new Error('Device switch unavailable');
    const old=localStream.getTracks().find(t=>t.kind===kind);
    if(!old)throw new Error('Original track unavailable');
    switching=true;const changed=[];
    try{
      for(const p of peers.values()){
        if(!current(p))continue;
        const sender=p.pc.getSenders().find(x=>x.track===old);
        if(!sender)throw new Error('Media sender unavailable');
        await sender.replaceTrack(next);changed.push({p,sender});
        if(closed)throw new Error('Call ended');
      }
      if(closed)throw new Error('Call ended');
      localStream.addTrack(next);localStream.removeTrack(old);if(!keepOld)old.stop();
    }catch(e){
      let failed=false;
      for(const {p,sender} of changed.reverse())if(current(p))try{await sender.replaceTrack(old);}catch{failed=true;}
      if(failed)close('device_switch_failed');
      throw e;
    }finally{switching=false;const snapshot=deferred;deferred=null;if(snapshot&&!closed)updateParticipants(snapshot);}
  }
  socket.on(EVENT,receive);socket.on('disconnect',disconnect);socket.on('group_video_call_ended',ended);socket.on('group_video_call_removed',ended);
  return {replaceLocalTrack,updateParticipants,handleSignal:receive,close,getPeerCount:()=>peers.size,whenIdle:()=>Promise.all([...peers.values()].map(p=>p.queue))};
}
