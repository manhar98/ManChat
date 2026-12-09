'use strict';
const id = v => String(v ?? '').toLowerCase();
const valid = v => /^[a-f0-9]{24}$/.test(v);
function createMissedNotifier({User, Group, Notification, getPush, canPush = async () => true}) {
  let ready;
  return async function notify({callId, sender, recipient, group=null, isMissed}) {
    callId=id(callId); sender=id(sender); recipient=id(recipient); group=group==null?null:id(group);
    if (![callId,sender,recipient].every(valid) || sender===recipient || (group!==null&&!valid(group)) || typeof isMissed!=='function' || !isMissed()) return 'skipped';
    const users=await User.find({_id:{$in:[sender,recipient]}}).select('_id isBlocked +blockedUsers').lean();
    const from=users.find(u=>id(u._id)===sender), to=users.find(u=>id(u._id)===recipient);
    const blocks=(u,target)=>(u.blockedUsers||[]).some(b=>id(b.user)===target);
    if(!from||!to||from.isBlocked||to.isBlocked||blocks(from,recipient)||blocks(to,sender)) return 'skipped';
    if(group && !await Group.exists({_id:group,isActive:true,$and:[{members:{$elemMatch:{user:sender}}},{members:{$elemMatch:{user:recipient}}}]})) return 'skipped';
    if(!ready) ready=Notification.init().catch(e=>{ready=undefined;throw e;});
    await ready;
    if(!isMissed()) return 'skipped';
    const type='missed_call';
    try {await Notification.create({recipient,sender,group,type,eventKey:`${type}:${group ? "group" : "personal"}:${callId}`});}
    catch(e){if(e.code===11000)return 'duplicate';throw e;}
    if(!isMissed()) return 'changed';
    if (!await canPush(recipient,type,group)) return 'muted_preference';
    if (!isMissed()) return 'changed';
    await getPush().sendToUser(recipient,type);
    return 'processed';
  };
}
let notify;
function queueMissedCallNotification(data){
  Promise.resolve().then(()=>{
    if(!notify){let push;notify=createMissedNotifier({User:require('../models/User'),Group:require('../models/Group'),Notification:require('../models/Notification'),canPush:require('./notificationPreference').canPush,getPush:()=>push ||= require('./webPushService').createWebPushService()});}
    return notify(data);
  }).catch(()=>console.warn('Missed call notification could not be processed'));
}
module.exports={createMissedNotifier,queueMissedCallNotification};

function queueGroupMissed(c) {
  if (!c.id || (c.status !== 'active' && !['normal','no_answer'].includes(c.endReason))) return;
  for (const p of c.members.values()) {
    if (p.status !== 'missed' || p.joinedAt || p.missedNotificationQueued) continue;
    p.missedNotificationQueued = true;
    queueMissedCallNotification({callId:c.id,sender:c.hostId,recipient:p.user,group:c.groupId,isMissed:()=>p.status==='missed'&&!p.joinedAt});
  }
}
module.exports.queueGroupMissed=queueGroupMissed;
