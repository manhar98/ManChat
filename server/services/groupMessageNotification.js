'use strict';
const id = v => String(v?._id ?? v ?? '').toLowerCase();
const valid = v => /^[a-f0-9]{24}$/.test(v);
const date = v => v == null ? NaN : new Date(v).getTime();
function createGroupNotifier({ Group, User, Notification, getPush, canPush = async () => true, now = Date.now }) {
  let ready;
  return async function notify(message) {
    const sender = id(message.sender), group = id(message.group), messageId = id(message._id), created = date(message.createdAt);
    const result = { sent: 0, skipped: 0, failed: 0, duplicate: 0 };
    if (![sender, group, messageId].every(valid) || !Number.isFinite(created) || message.messageType === 'system' || message.isDeletedForEveryone) return result;
    const eligible = m => valid(id(m.user)) && date(m.joinedAt) <= created;
    const row = await Group.findOne({_id:group,isActive:true}).select('members').lean();
    if (!row?.members?.some(m => id(m.user) === sender && eligible(m))) return result;
    const ids = [...new Set(row.members.filter(eligible).map(m => id(m.user)))];
    const users = await User.find({_id:{$in:ids}}).select('_id isBlocked +blockedUsers +mutedChats').lean();
    const from = users.find(u=>id(u._id)===sender);
    if (!from || from.isBlocked) return result;
    const blocked = (u,target) => (u.blockedUsers||[]).some(b=>id(b.user)===target);
    const muted = u => (u.mutedChats||[]).some(m=>id(m.user)===sender && (m.isPermanent || date(m.mutedUntil)>now()));
    if (!ready) ready = Notification.init().catch(e=>{ready=undefined;throw e;});
    await ready;
    const eventKey = `group_message:${messageId}`;
    // Bounded concurrency; each recipient is isolated from failures.
    const recipients = ids.filter(x=>x!==sender);
    for(let i=0;i<recipients.length;i+=5) await Promise.all(recipients.slice(i,i+5).map(async recipient=>{
      try {
        const to = users.find(u=>id(u._id)===recipient);
        if (!to || to.isBlocked || blocked(from,recipient) || blocked(to,sender) || muted(to)) {result.skipped++;return;}
        // Recheck current membership before creating history and dispatching.
        const current = await Group.exists({_id:group,isActive:true,$and:[{members:{$elemMatch:{user:sender,joinedAt:{$lte:new Date(created)}}}},{members:{$elemMatch:{user:recipient,joinedAt:{$lte:new Date(created)}}}}]});
        if (!current) {result.skipped++;return;}
        try {await Notification.create({recipient,sender,group,type:'group_message',eventKey});}
        catch(e){if(e.code===11000){result.duplicate++;return;}throw e;}
        if (!await canPush(recipient,'group_message',group)) {result.skipped++;return;}
        const delivery=await getPush().sendToUser(recipient,'group_message');
        result.sent+=delivery?.sent||0; result.failed+=delivery?.failed||0;
      }catch{result.failed++;}
    }));
    return result;
  };
}
let notify;
function queueGroupNotification(message){
  const snapshot={_id:id(message._id),sender:id(message.sender),group:id(message.group),createdAt:message.createdAt,messageType:message.messageType,isDeletedForEveryone:message.isDeletedForEveryone};
  Promise.resolve().then(()=>{
    if(!notify){let push;notify=createGroupNotifier({Group:require('../models/Group'),User:require('../models/User'),Notification:require('../models/Notification'),canPush:require('./notificationPreference').canPush,getPush:()=>push ||= require('./webPushService').createWebPushService()});}
    return notify(snapshot);
  }).catch(()=>console.warn('Group notification could not be processed'));
}
module.exports={createGroupNotifier,queueGroupNotification};
