'use strict';
function parsePoll(text){
  if(typeof text!=='string'||!text.startsWith('📊 ')||text.length>1000||/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(text))return null;
  const [question,...options]=text.slice(3).split(' | ');
  if(!question||question.length>180||options.length<2||options.length>6||
    options.some(x=>!x||x.length>80)||[question,...options].some(x=>x.includes('|')||x!==x.trim())||
    new Set(options.map(x=>x.normalize('NFC').toLowerCase())).size!==options.length)return null;
  return {question,options};
}
function tally(state,n,side){
 const counts=Array(n).fill(0);
 for(const key of ['sender','receiver']){
   const v=state[key];
   if(Number.isInteger(v)&&v>=0&&v<n)counts[v]++;
 }
 return {counts,mine:state[side]??null};
}
function handlers({Message,User,isEitherBlocked}){
 return async function poll(req,res){
   res.set('Cache-Control','private, no-store');
   const fail=(status)=>res.status(status).json({success:false});
   const id=req.params.id,uid=String(req.user?._id||'');
   if(!/^[a-f0-9]{24}$/.test(uid))return fail(401);
   if(!/^[a-f0-9]{24}$/.test(id))return fail(400);
   const vote=req.method==='POST';
   try{
     const filter={_id:id,$or:[{sender:uid},{receiver:uid}],deletedFor:{$ne:uid},isDeletedForEveryone:{$ne:true},messageType:'text'};
     const msg=await Message.findOne(filter).select('sender receiver text editedAt poll5').lean();
     if(!msg)return fail(404);
     const parsed=parsePoll(msg.text);
     if(!parsed)return fail(404);
     const side=String(msg.sender)===uid?'sender':'receiver';
     const peer=String(side==='sender'?msg.receiver:msg.sender);
     if(peer===uid||!await User.exists({_id:peer,isBlocked:{$ne:true},isPhoneVerified:true})||await isEitherBlocked(uid,peer))return fail(403);
     const version=String(msg.editedAt?.getTime()||0);
     const digest=require('node:crypto').createHash('sha256').update(msg.text).digest('hex');
     const previous=msg.poll5;
     const current=previous?.version===version && previous?.digest===digest ? previous:{};
     const n=parsed.options.length;
     if(!vote)return res.json({...tally(current,n,side),source:msg.text,version});
     const body=req.body;
     if(!body||Object.keys(body).length!==3||body.source!==msg.text||body.version!==version)return fail(409);
     const v=body.choice;
     if(v!==null&&(!Number.isInteger(v)||v<0||v>=n))return fail(400);
     const state={version,digest,revision:(previous?.revision||0)+1,
       sender:current.sender??null,receiver:current.receiver??null,[side]:v};
     const condition={...filter,text:msg.text,editedAt:msg.editedAt??null,
       sender:msg.sender,receiver:msg.receiver,'poll5.revision':previous?.revision??null};
     const result=await Message.updateOne(condition,{$set:{poll5:state}},{timestamps:false});
     if(result.matchedCount!==1)return fail(409);
     try{req.app.get('io')?.to(uid).to(peer).emit('poll5_changed',{id});}catch{}
     return res.json({...tally(state,n,side),source:msg.text,version});
   }catch{return fail(503)}
 };
}
module.exports={handlers,parsePoll,tally};
