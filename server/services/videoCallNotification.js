'use strict';
const id = v => String(v ?? '').toLowerCase();
const valid = v => /^[a-f0-9]{24}$/.test(v);
function createVideoNotifier({User, Group, Notification, getPush, canPush = async () => true}) {
  let ready;
  return async function notify({callId, sender, recipient, group=null, isRinging}) {
    callId=id(callId); sender=id(sender); recipient=id(recipient); group=group==null?null:id(group);
    if (![callId,sender,recipient].every(valid) || sender===recipient || (group!==null&&!valid(group)) || typeof isRinging!=='function' || !isRinging()) return 'skipped';
    const users=await User.find({_id:{$in:[sender,recipient]}}).select('_id isBlocked +blockedUsers').lean();
    const from=users.find(u=>id(u._id)===sender), to=users.find(u=>id(u._id)===recipient);
    const blocks=(u,target)=>(u.blockedUsers||[]).some(b=>id(b.user)===target);
    if(!from||!to||from.isBlocked||to.isBlocked||blocks(from,recipient)||blocks(to,sender)) return 'skipped';
    if(group && !await Group.exists({_id:group,isActive:true,$and:[{members:{$elemMatch:{user:sender}}},{members:{$elemMatch:{user:recipient}}}]})) return 'skipped';
    if(!ready) ready=Notification.init().catch(e=>{ready=undefined;throw e;});
    await ready;
    if(!isRinging()) return 'skipped';
    const type=group?'group_video_call':'video_call';
    try {await Notification.create({recipient,sender,group,type,eventKey:`${type}:${callId}`});}
    catch(e){if(e.code===11000)return 'duplicate';throw e;}
    if(!isRinging()) return 'ended';
    if (!await canPush(recipient,type,group)) return 'muted_preference';
    if (!isRinging()) return 'changed';
    await getPush().sendToUser(recipient,type);
    return 'processed';
  };
}
let notify;
function queueVideoCallNotification(data){
  Promise.resolve().then(()=>{
    if(!notify){let push;notify=createVideoNotifier({User:require('../models/User'),Group:require('../models/Group'),Notification:require('../models/Notification'),canPush:require('./notificationPreference').canPush,getPush:()=>push ||= require('./webPushService').createWebPushService()});}
    return notify(data);
  }).catch(()=>console.warn('Video call notification could not be processed'));
}
module.exports={createVideoNotifier,queueVideoCallNotification};
