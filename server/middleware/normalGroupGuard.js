'use strict';
const EMOJIS = Object.freeze(['👍','❤️','😂','😮','😢','🙏']);
const validId = v => typeof v === 'string' && /^[a-f0-9]{24}$/i.test(v);
function createNormalGroupGuard(action) {
  if (!['send','edit','reaction'].includes(action)) throw new Error('Unknown group action');
  return (req,res,next) => {
    const fail = (status,message) => res.status(status).json({success:false,message});
    res.set('Cache-Control','no-store');
    if (!validId(String(req.user?._id || ''))) return fail(401,'Please sign in again');
    if (!validId(req.params?.groupId) || (action !== 'send' && !validId(req.params?.messageId))) return fail(400,'Invalid group or message ID');
    const b = req.body;
    const fields = action === 'send' ? ['mode','text','replyTo'] : action === 'edit' ? ['mode','text'] : ['mode','emoji'];
    if (!req.is('application/json') || !b || typeof b !== 'object' || Array.isArray(b) || !Object.hasOwn(b,'mode') || b.mode !== 'normal' || Object.keys(b).some(k=>!fields.includes(k))) return fail(400,'Invalid normal group request');
    if (action === 'reaction' ? !EMOJIS.includes(b.emoji) : typeof b.text !== 'string' || !b.text.trim() || b.text.trim().length > 5000) return fail(400,'Invalid message text or emoji');
    if (action === 'send' && Object.hasOwn(b,'replyTo') && b.replyTo !== null && !validId(b.replyTo)) return fail(400,'Invalid reply message');
    return next();
  };
}
module.exports = {createNormalGroupGuard, EMOJIS};
