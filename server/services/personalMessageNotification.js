'use strict';
const id = v => String(v ?? '').toLowerCase();
const valid = v => /^[a-f0-9]{24}$/.test(v);
function createPersonalNotifier({ User, Notification, getPush, canPush = async () => true, now = Date.now }) {
  let ready;
  return async function notify(message) {
    const sender = id(message.sender), recipient = id(message.receiver), messageId = id(message._id);
    if (![sender, recipient, messageId].every(valid) || sender === recipient) return 'invalid';
    const users = await User.find({ _id: { $in: [sender, recipient] } }).select('_id isBlocked +blockedUsers +mutedChats').lean();
    const from = users.find(u => id(u._id) === sender), to = users.find(u => id(u._id) === recipient);
    if (!from || !to || from.isBlocked || to.isBlocked ||
        (from.blockedUsers || []).some(b => id(b.user) === recipient) ||
        (to.blockedUsers || []).some(b => id(b.user) === sender)) return 'blocked';
    if ((to.mutedChats || []).some(m => id(m.user) === sender && (m.isPermanent || (m.mutedUntil && new Date(m.mutedUntil).getTime() > now())))) return 'muted';
    if (!ready) ready = Notification.init().catch(e => { ready = undefined; throw e; });
    await ready;
    const eventKey = `personal_message:${messageId}`;
    try {
      await Notification.create({ recipient, sender, type: 'personal_message', eventKey });
    } catch (e) { if (e.code === 11000) return 'duplicate'; throw e; }
    if (!await canPush(recipient, 'personal_message')) return 'muted_preference';
    return getPush().sendToUser(recipient, 'personal_message');
  };
}
let notify;
function queuePersonalNotification(message) {
  // Snapshot only IDs. Push failures must never change a saved message response.
  const snapshot = { _id: message._id, sender: message.sender, receiver: message.receiver };
  Promise.resolve().then(() => {
    if (!notify) {
      let push;
      notify = createPersonalNotifier({ User: require('../models/User'), Notification: require('../models/Notification'), canPush: require('./notificationPreference').canPush, getPush: () => push ||= require('./webPushService').createWebPushService() });
    }
    return notify(snapshot);
  }).catch(() => console.warn('Personal notification could not be processed'));
}
module.exports = { createPersonalNotifier, queuePersonalNotification };
