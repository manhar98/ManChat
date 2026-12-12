'use strict';
const validId = v => typeof v === 'string' && /^[a-f0-9]{24}$/i.test(v);
const types = new Map([['image/jpeg','image'],['image/png','image'],['image/webp','image'],['image/gif','image'],['video/mp4','video'],['video/webm','video'],['application/pdf','document'],['application/vnd.openxmlformats-officedocument.wordprocessingml.document','document'],['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','document']]);
const deny = (res,status,message) => res.status(status).json({success:false,message});
function createGroupMediaAccess(Group) {
  return async (req,res,next) => {
    res.set('Cache-Control','no-store');
    const user=String(req.user?._id||''), group=req.params?.groupId;
    if(!validId(user)) return deny(res,401,'Please sign in again');
    if(!validId(group)||!req.is('multipart/form-data')) return deny(res,400,'Invalid group upload');
    try {
      if(!await Group.exists({_id:group,isActive:true,'members.user':user,$or:[{'settings.onlyAdminsCanSend':false},{members:{$elemMatch:{user,role:'admin'}}}]})) return deny(res,403,'Group messaging permission denied');
    } catch {return deny(res,503,'Unable to verify group permissions');}
    return next();
  };
}
function createGroupMediaGuard(voice=false) {
  return (req,res,next) => {
    const b=req.body,f=req.file;
    if(!validId(String(req.user?._id||''))) return deny(res,401,'Please sign in again');
    if(!validId(req.params?.groupId)||!req.is('multipart/form-data')||!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==2||!Object.hasOwn(b,'mode')||!Object.hasOwn(b,'text')||b.mode!==(voice?'normal-voice':'normal')||typeof b.text!=='string'||b.text.length>5000||(voice&&b.text!=='')) return deny(res,400,'Invalid normal group upload');
    if(!f||!Buffer.isBuffer(f.buffer)||!Number.isSafeInteger(f.size)||f.size<1||f.size!==f.buffer.length) return deny(res,400,'Invalid file');
    if(f.size>10*1024*1024) return deny(res,413,'Maximum file size is 10 MB');
    const mime=typeof f.mimetype==='string'?f.mimetype.split(';')[0].trim().toLowerCase():'';
    const kind=voice?(mime==='audio/webm'?'audio':null):types.get(mime);
    if(!kind) return deny(res,400,'Unsupported group media type');
    req.normalGroupMediaKind=kind;
    return next();
  };
}
module.exports={createGroupMediaAccess,createGroupMediaGuard};
