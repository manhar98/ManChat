// Incoming ringing is independent of the microphone. The server owns invitation expiry.
export function groupRingMode(view,userId){
  if(view?.phase==='incoming')return 'incoming';
  if(view?.phase==='active'&&view.snapshot?.hostId===userId&&
     view.snapshot.status==='active'&&!view.snapshot.connectedAt&&
     view.snapshot.participants?.some(p=>p.status==='invited'))return 'ringing';
  return null;
}
export function groupCallElapsed(snapshot,now=Date.now()){
  if(!snapshot?.connectedAt)return null;
  const start=Date.parse(snapshot.connectedAt);
  if(!Number.isFinite(start)||!Number.isFinite(now))return null;
  return Math.max(0,now-start);
}
export function groupPhaseLabel(view){
  if(view?.phase==='incoming')return 'Incoming group voice call';
  if(view?.phase==='accepting')return 'Waiting for microphone permission…';
  if(view?.phase==='joining')return 'Joining group call…';
  if(view?.phase==='active')return view.snapshot?.connectedAt?'Group voice call':'Calling members…';
  return 'Select participants';
}
