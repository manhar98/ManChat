const { queueMissedCallNotification, queueGroupMissed } = require('../services/missedCallNotification');
const { queueVideoCallNotification } = require('../services/videoCallNotification');
const GroupVideoCall = require('../models/GroupVideoCall');
const Group = require('../models/Group');
const User = require('../models/User');
const { prepareGroupVideoCall } = require('../controllers/groupVideoCallController');
const { reserveGroupUsers, releaseGroupUser } = require('./callSignaling');
const { buildVoiceIceConfig } = require('../utils/voiceIceConfig');

// Single server process, no media or SDP persisted. Only explicitly capable sockets receive invitations.
const groupLocks = require('./groupMediaLocks');
const sessions = new Map(), groups = new Map(), capable = new Set();
const RING_MS = 30000, PRIVACY_MS = 15000;
const validId = x => typeof x === 'string' && /^[a-f0-9]{24}$/i.test(x);
const fail = message => { throw Object.assign(new Error(message), { publicError: true }); };
const report = e => console.error('Group call service:', e.message);
const enqueue = (c, fn) => { const p = c.queue.then(fn); c.queue = p.catch(()=>{}); return p; };
const live = p => ['invited','joined'].includes(p?.status);
const row = p => ({user:p.user,status:p.status,invitedAt:p.invitedAt,joinedAt:p.joinedAt,leftAt:p.leftAt});
const snapshot = c => ({callId:c.id,groupId:c.groupId,hostId:c.hostId,callType:'video',status:c.status,
  startedAt:c.startedAt,connectedAt:c.connectedAt,endedAt:c.endedAt || null,duration:c.duration || 0,
  endReason:c.endReason || null,revision:c.revision || 0,participants:[...c.members.values()].map(row)});
const connected = (io,id) => !!io.sockets.sockets.get(id)?.connected;
const recipients = (io,id) => [...(io.sockets.adapter.rooms.get(id)||[])].filter(s=>capable.has(s)&&connected(io,s));
const emitTo = (io,ids,event,data) => { for(const id of new Set(ids)) if(connected(io,id)) io.to(id).emit(event,data); };
const socketsOf = p => p.status==='joined' ? [p.socketId] : p.status==='invited' ? [...p.invites] : [];
const broadcast = (io,c,event,extra={}) => emitTo(io,[...c.members.values()].flatMap(socketsOf),event,{...snapshot(c),...extra});
const release = c => {
  clearTimeout(c.timer); clearInterval(c.privacyTimer);
  if (sessions.get(c.id)===c) sessions.delete(c.id);
  if (groups.get(c.groupId)===c) groups.delete(c.groupId);
  groupLocks.release(c.groupId,c);
  for(const p of c.members.values()) releaseGroupUser(p.user,c);
};
const update = async c => {
  c.revision=(c.revision || 0)+1;
  const result = await GroupVideoCall.updateOne({_id:c.id,status:'active'},{$set:{participants:[...c.members.values()].map(row),
    status:c.status,connectedAt:c.connectedAt,endedAt:c.endedAt || null,duration:c.duration || 0,endReason:c.endReason || null,endedBy:c.endedBy || null}});
  if(result.matchedCount!==1) throw new Error('Group call record is no longer active');
  queueGroupMissed(c);
};
const finish = async (io,c,status,reason,endedBy=null) => {
  if(c.status!=='active') return;
  const targets=[...c.members.values()].flatMap(socketsOf);
  c.status=status;c.endedAt=new Date();c.endReason=reason;c.endedBy=endedBy;
  c.duration=c.connectedAt?Math.max(0,Math.floor((c.endedAt-c.connectedAt)/1000)):0;
  for(const p of c.members.values()) {
    if(p.status==='joined'){p.status='left';p.leftAt=c.endedAt;}
    else if(p.status==='invited')p.status='missed';
  }
  clearTimeout(c.timer);clearInterval(c.privacyTimer);
  emitTo(io,targets,'group_video_call_ended',{...snapshot(c),revision:(c.revision||0)+1});
  try { if(c.id) await update(c); }
  catch(e){report(e);} finally{release(c);}
};
const privacyAllowed = async (c,extraId=null) => {
  const ids=[...new Set([...c.members.values()].filter(live).map(p=>p.user).concat(extraId?[extraId]:[]))];
  const group=await Group.findOne({_id:c.groupId,isActive:true}).select('members.user members.joinedAt').lean();
  if(!group || ids.some(id=>!group.members.some(m=>String(m.user)===id && m.joinedAt && new Date(m.joinedAt)<=c.startedAt)))return false;
  const users=await User.find({_id:{$in:ids},isBlocked:{$ne:true},isPhoneVerified:true}).select('_id blockedUsers').lean();
  if(users.length!==ids.length)return false;
  return !users.some(u=>(u.blockedUsers||[]).some(b=>ids.includes(String(b.user))));
};
const verify = async (io,c) => {
  if(c.status!=='active')fail('Group call unavailable');
  let allowed;
  try{allowed=await privacyAllowed(c);}catch(e){await finish(io,c,'failed','network_error');throw e;}
  if(!allowed){await finish(io,c,'failed','blocked');fail('Group call unavailable');}
};
const persist = async (io,c) => {try{await update(c);}catch(e){await finish(io,c,'failed','network_error');throw e;}};
const checkEmpty = async(io,c) => {
  const joined=[...c.members.values()].filter(p=>p.status==='joined').length;
  const pending=[...c.members.values()].some(p=>p.status==='invited');
  if(!joined || (joined<2&&!pending)) {
    await finish(io,c,c.connectedAt?'ended':'cancelled',c.connectedAt?'normal':'no_answer');return true;
  } return false;
};
const removeParticipant = async(io,c,p,status) => {
  const targets=socketsOf(p);p.status=status;p.socketId=null;
  for(const key of c.pairs.keys())if(key.split(':').includes(p.user))c.pairs.delete(key);
  if(status==='left')p.leftAt=new Date();
  // Close the leaving device, including all ringing tabs for a decline.
  emitTo(io,targets,'group_video_call_removed',{callId:c.id,status});
  // Release only after DB write; remaining peers learn to close this connection.
  if(await checkEmpty(io,c))return;
  await persist(io,c);releaseGroupUser(p.user,c);broadcast(io,c,'group_video_call_updated');
};
const schedulePrivacy=(io,c)=>{
  if(c.privacyPending||c.status!=='active')return c.privacyPending||Promise.resolve();
  const p=enqueue(c,async()=>{if(c.status==='active')await verify(io,c);});c.privacyPending=p;
  p.then(()=>{if(c.privacyPending===p)c.privacyPending=null;},()=>{if(c.privacyPending===p)c.privacyPending=null;});return p;
};
function registerGroupVideoCallEvents(io,socket){
  const userId=String(socket.userId);if(!validId(userId))return;
  const budgets={cmd:{since:0,n:0},signal:{since:0,n:0}};
  const handle=(event,fn)=>socket.on(event,async(data,ack)=>{
    try{
      if(!socket.connected||!data||typeof data!=='object'||Array.isArray(data))fail('Invalid group call request');
      const signal=event==='group_video_call_signal',b=budgets[signal?'signal':'cmd'],now=Date.now();
      if(now-b.since>=10000){b.since=now;b.n=0;}
      if(++b.n>(signal?300:40))fail('Too many group call requests');
      const result=await fn(data);if(typeof ack==='function')ack({success:true,...result});
    }catch(e){if(!e.publicError&&!e.status&&e.code!==11000)report(e);
      const message=e.publicError?e.message:e.code===11000?'A group call is already active':([400,403,404,409].includes(e.status)?e.message:'Group call operation failed');
      const response={success:false,message};if(typeof ack==='function')ack(response);else socket.emit('group_video_call_error',response);}
  });
  const get=(id)=>{if(!validId(id))fail('Invalid call ID');const c=sessions.get(id.toLowerCase());if(!c||c.status!=='active'||!c.members.has(userId))fail('Group call unavailable');return c;};
  const joined=c=>{const p=c.members.get(userId);if(c.status!=='active'||p?.status!=='joined'||p.socketId!==socket.id||!socket.connected)fail('Group call access denied');return p;};
  const invited=c=>{const p=c.members.get(userId);if(c.status!=='active'||p?.status!=='invited'||!p.invites.has(socket.id)||!socket.connected)fail('Group invitation unavailable');return p;};
  handle('group_video_call_capabilities',async({video})=>{if(video!==true)fail('Invalid capabilities');capable.add(socket.id);return {video:true,maxParticipants:4};});
  handle('group_video_call_start',async({groupId,memberIds,callType='video'})=>{
    if(!capable.has(socket.id)||callType!=='video')fail('Group video calling is not enabled');
    const prepared=await prepareGroupVideoCall(groupId,userId,memberIds);
    groupId=prepared.groupId;if(groups.has(groupId))fail('A group call is already active');
    const now=new Date(),c={id:null,groupId,hostId:userId,status:'active',startedAt:now,connectedAt:null,members:new Map(),pairs:new Map(),queue:Promise.resolve()};
    for(const id of prepared.participantIds){const host=id===userId,invites=new Set(host?[]:recipients(io,id));c.members.set(id,{user:id,status:host?'joined':invites.size?'invited':'missed',invitedAt:now,joinedAt:host?now:null,leftAt:null,socketId:host?socket.id:null,invites});}
    if(!socket.connected)fail('Group call disconnected');
    if(![...c.members.values()].some(p=>p.status==='invited'))fail('No selected members are ready for video calls. Ask them to log in, refresh ManChat and try again.');
    if(!groupLocks.acquire(groupId,c))fail('A group call is already active');
    if(!reserveGroupUsers([...c.members.values()].filter(live).map(p=>p.user),c)){groupLocks.release(groupId,c);fail('One or more users are busy');}
    groups.set(groupId,c);
    return enqueue(c,async()=>{try{
      if(!await privacyAllowed(c))fail('Group call unavailable');
      const record=await GroupVideoCall.create({group:groupId,host:userId,callType:'video',status:'active',startedAt:now,participants:[...c.members.values()].map(row)});
      c.id=String(record._id);sessions.set(c.id,c);
      await verify(io,c);
      if(!socket.connected){await finish(io,c,'cancelled','disconnected',userId);return snapshot(c);}
      // Some invited sockets may have disconnected during database creation.
      for(const p of c.members.values())if(p.status==='invited'&&![...p.invites].some(id=>connected(io,id))){p.status='missed';releaseGroupUser(p.user,c);}
      if(await checkEmpty(io,c))return snapshot(c);
      await persist(io,c);
      socket.emit('group_video_call_started',snapshot(c));
      for(const p of c.members.values())if(p.status==='invited')emitTo(io,p.invites,'group_video_call_incoming',snapshot(c));
      for(const p of c.members.values())if(p.status==='invited')queueVideoCallNotification({callId:c.id,sender:userId,recipient:p.user,group:groupId,isRinging:()=>c.status==='active'&&p.status==='invited'});
      c.timer=setTimeout(()=>enqueue(c,async()=>{
        if(c.status!=='active')return;
        const expired=[...c.members.values()].filter(p=>p.status==='invited');
        for(const p of expired){emitTo(io,p.invites,'group_video_call_removed',{callId:c.id,status:'missed'});p.status='missed';}
        if(await checkEmpty(io,c))return;
        await persist(io,c);for(const p of expired)releaseGroupUser(p.user,c);broadcast(io,c,'group_video_call_updated');
      }).catch(report),RING_MS);c.timer.unref?.();
      c.privacyTimer=setInterval(()=>schedulePrivacy(io,c).catch(report),PRIVACY_MS);c.privacyTimer.unref?.();
      return snapshot(c);
    }catch(e){if(c.id&&c.status==='active')await finish(io,c,'failed','network_error');else release(c);throw e;}});
  });
  handle('group_video_call_accept',async({callId})=>{const c=get(callId);return enqueue(c,async()=>{
    const p=invited(c);await verify(io,c);invited(c);
    p.status='joined';p.socketId=socket.id;p.joinedAt=new Date();if(!c.connectedAt)c.connectedAt=p.joinedAt;
    await persist(io,c);
    if(!socket.connected){await removeParticipant(io,c,p,'left');fail('Group call disconnected');}
    emitTo(io,[...p.invites].filter(id=>id!==socket.id),'group_video_call_removed',{callId:c.id,status:'answered_elsewhere'});p.invites.clear();
    broadcast(io,c,'group_video_call_updated');return snapshot(c);
  });});
  // Step 9/11 client contract: acknowledge discovery even when no call exists.
  handle('group_video_call_rejoin_info',async({groupId})=>{
    if(!capable.has(socket.id)||!validId(groupId))fail('Invalid group call request');
    const c=groups.get(groupId.toLowerCase());
    if(!c||!c.id)return {available:false};
    return enqueue(c,async()=>{
      if(c.status!=='active'||c.members.get(userId)?.status!=='left'||!socket.connected)return {available:false};
      if(!await privacyAllowed(c,userId))return {available:false};
      return {available:true,call:snapshot(c)};
    });
  });
  handle('group_video_call_rejoin',async({callId})=>{
    if(!capable.has(socket.id))fail('Group video calling is not enabled');
    const c=get(callId);
    return enqueue(c,async()=>{
      const p=c.members.get(userId);
      if(c.status!=='active'||p?.status!=='left'||!socket.connected)fail('Group call unavailable');
      if(!await privacyAllowed(c,userId))fail('Group call unavailable');
      if(!socket.connected)fail('Group call disconnected');
      if(!reserveGroupUsers([userId],c))fail('User is busy');
      p.status='joined';p.socketId=socket.id;p.joinedAt=new Date(Math.max(Date.now(),new Date(p.joinedAt||0).getTime()+1));p.leftAt=null;p.invites.clear();
      for(const key of c.pairs.keys())if(key.split(':').includes(userId))c.pairs.delete(key);
      await persist(io,c);
      if(!socket.connected){await removeParticipant(io,c,p,'left');fail('Group call disconnected');}
      broadcast(io,c,'group_video_call_updated');return snapshot(c);
    });
  });
  handle('group_video_call_reject',async({callId})=>{const c=get(callId);return enqueue(c,async()=>{const p=invited(c);await removeParticipant(io,c,p,'declined');return snapshot(c);});});
  handle('group_video_call_leave',async({callId})=>{const c=get(callId);return enqueue(c,async()=>{const p=joined(c);await removeParticipant(io,c,p,'left');return snapshot(c);});});
  handle('group_video_call_end',async({callId})=>{const c=get(callId);return enqueue(c,async()=>{joined(c);if(c.hostId!==userId)fail('Only the host can end the group call');await finish(io,c,c.connectedAt?'ended':'cancelled',c.connectedAt?'normal':'cancelled',userId);return snapshot(c);});});
  handle('group_video_call_ice_config',async({callId})=>{const c=get(callId);return enqueue(c,async()=>{joined(c);await verify(io,c);joined(c);return buildVoiceIceConfig(userId);});});
  handle('group_video_call_signal',async({callId,targetId,signal})=>{const c=get(callId);return enqueue(c,async()=>{
    joined(c);await verify(io,c);joined(c);if(!validId(targetId)||targetId.toLowerCase()===userId)fail('Invalid signal target');targetId=targetId.toLowerCase();
    const target=c.members.get(targetId);if(target?.status!=='joined'||!connected(io,target.socketId))fail('Peer unavailable');
    if(!signal||typeof signal!=='object'||Array.isArray(signal))fail('Invalid signal');
    const key=[userId,targetId].sort().join(':'),pair=c.pairs.get(key)||{offer:false,answer:false,ice:0};let safe;
    if(signal.type==='offer'||signal.type==='answer'){
      const offer=signal.type==='offer';if((offer?(userId>targetId||pair.offer):(userId<targetId||!pair.offer||pair.answer))||typeof signal.sdp!=='string'||!signal.sdp.length||signal.sdp.length>100000)fail('Invalid SDP signal');
      safe={type:signal.type,sdp:signal.sdp};if(offer)pair.offer=true;else pair.answer=true;
    }else if(signal.type==='ice'){
      const x=signal.candidate;if(!x||typeof x.candidate!=='string'||x.candidate.length>4096||(x.sdpMid!=null&&(typeof x.sdpMid!=='string'||x.sdpMid.length>256))||(x.sdpMLineIndex!=null&&(!Number.isSafeInteger(x.sdpMLineIndex)||x.sdpMLineIndex<0||x.sdpMLineIndex>65535))||(x.usernameFragment!=null&&(typeof x.usernameFragment!=='string'||x.usernameFragment.length>256))||pair.ice>=512)fail('Invalid ICE candidate');
      safe={type:'ice',candidate:{candidate:x.candidate,sdpMid:x.sdpMid??null,sdpMLineIndex:x.sdpMLineIndex??null,usernameFragment:x.usernameFragment??null}};pair.ice++;
    }else fail('Invalid signal type');
    c.pairs.set(key,pair);io.to(target.socketId).emit('group_video_call_signal',{callId:c.id,senderId:userId,signal:safe});
  });});
  socket.on('disconnect',()=>{
    capable.delete(socket.id);
    for(const c of groups.values()){
      const p=c.members.get(userId);if(!p||!live(p))continue;
      enqueue(c,async()=>{if(c.status!=='active'||!c.id)return;
        if(p.status==='joined'&&p.socketId===socket.id)await removeParticipant(io,c,p,'left');
        else if(p.status==='invited'&&p.invites.delete(socket.id)&&![...p.invites].some(id=>connected(io,id)))await removeParticipant(io,c,p,'missed');
      }).catch(report);
    }
  });
}
registerGroupVideoCallEvents.onContactPrivacyChanged=async(io,first,second)=>{
  for(const c of sessions.values())if(live(c.members.get(String(first))||{})&&live(c.members.get(String(second))||{}))await schedulePrivacy(io,c).catch(()=>{});
};
registerGroupVideoCallEvents.recoverStaleCalls=async()=>{
  // Startup only, before accepting connections, on a single instance.
  const now=new Date();
  await GroupVideoCall.updateMany({status:'active'},{$set:{status:'failed',endedAt:now,endReason:'server_restart','participants.$[joined].status':'left','participants.$[joined].leftAt':now,'participants.$[invited].status':'missed'}},{arrayFilters:[{'joined.status':'joined'},{'invited.status':'invited'}]});
};
module.exports=registerGroupVideoCallEvents;
