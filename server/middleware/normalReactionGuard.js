'use strict';
const EMOJIS = Object.freeze(['👍','❤️','😂','😮','😢','🙏']);
const validId = value => typeof value === 'string' && /^[a-f0-9]{24}$/.test(value);
function createNormalReactionGuard({findVisible,activeReceiver,isEitherBlocked}) {
  return async (req,res,next) => {
    const fail=(status,message)=>res.status(status).json({success:false,message});
    res.set('Cache-Control','no-store');
    const self=String(req.user?._id||''), id=req.params?.messageId, b=req.body;
    if (!validId(self)) return fail(401,'Please sign in again');
    if (!validId(id) || !req.is('application/json') || !b || typeof b!=='object' || Array.isArray(b) || Object.keys(b).length!==2 || !Object.hasOwn(b,'mode') || !Object.hasOwn(b,'emoji') || b.mode!=='normal' || !EMOJIS.includes(b.emoji)) return fail(400,'Invalid normal reaction');
    try {
      const m=await findVisible(id,self);
      const from=String(m?.sender||''), to=String(m?.receiver||'');
      if (!m || m.isDeletedForEveryone || !validId(from) || !validId(to) || from===to || (from!==self && to!==self) || (m.deletedFor||[]).some(v=>String(v)===self)) return fail(404,'Message unavailable');
      const peer=from===self?to:from;
      if (!await activeReceiver(peer) || await isEitherBlocked(self,peer)) return fail(403,'Contact unavailable for messaging');
    } catch { return fail(503,'Unable to verify message access'); }
    return next();
  };
}
module.exports={createNormalReactionGuard,EMOJIS};
