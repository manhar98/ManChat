'use strict';
const validId = v => typeof v === 'string' && /^[a-f0-9]{24}$/.test(v);
const textOnly = m => m && !m.attachment && (!m.messageType || m.messageType === 'text') && !m.isDeletedForEveryone;
function createNormalActionGuard({ action, findVisible, activeReceiver, isEitherBlocked }) {
  if (!['edit','forward'].includes(action)) throw Error('Invalid normal action');
  return async (req, res, next) => {
    const fail = (status, message) => res.status(status).json({success:false,message});
    res.set('Cache-Control','no-store');
    const self = String(req.user?._id || ''), b = req.body;
    if (!validId(self)) return fail(401,'Please sign in again');
    const keys = action === 'edit' ? ['mode','text'] : ['mode','messageId','receiverId'];
    if (!req.is('application/json') || !b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).length !== keys.length || !keys.every(k=>Object.hasOwn(b,k)) || b.mode !== 'normal') return fail(400,'Invalid normal chat action');
    const id = action === 'edit' ? req.params?.messageId : b.messageId;
    if (!validId(id) || (action === 'edit' ? typeof b.text !== 'string' || !b.text.trim() || b.text.length > 5000 : !validId(b.receiverId) || b.receiverId === self)) return fail(400,'Invalid normal chat action');
    try {
      const m = await findVisible(id,self);
      const from = String(m?.sender || ''), to = String(m?.receiver || '');
      if (!textOnly(m) || !validId(from) || !validId(to) || from === to || (from !== self && to !== self) || (action === 'edit' && from !== self)) return fail(404,'Message unavailable');
      const peer = from === self ? to : from;
      const targets = new Set([peer, ...(action === 'forward' ? [b.receiverId] : [])]);
      for (const target of targets) if (!await activeReceiver(target) || await isEitherBlocked(self,target)) return fail(403,'Contact unavailable for messaging');
    } catch { return fail(503,'Unable to verify message access'); }
    return next();
  };
}
module.exports = {createNormalActionGuard};
