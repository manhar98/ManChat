const ID=/^[a-f0-9]{24}$/i;
const fields='_id name isOnline isBlocked isPhoneVerified createdAt lastSeen';
function parseQuery(q={}) {
 const search=q.search??'', filter=q.filter??'all', page=q.page??'1';
 if(typeof search!=='string'||search.length>80||!['all','online','offline','blocked'].includes(filter)||typeof page!=='string'||!/^\d{1,4}$/.test(page)||+page<1||+page>1000) throw Error('Invalid query');
 const where={}; const term=search.trim();
 if(term) where.name={$regex:term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),$options:'i'};
 if(filter==='blocked')where.isBlocked=true;
 if(filter==='online'||filter==='offline'){where.isBlocked={$ne:true};where.isOnline=filter==='online'?true:{$ne:true};}
 return {where,page:+page,limit:20};
}
function safeUser(u){return {id:String(u._id),name:String(u.name??''),online:u.isOnline===true,blocked:u.isBlocked===true,verified:u.isPhoneVerified===true,createdAt:u.createdAt??null,lastSeen:u.lastSeen??null};}
async function listUsers(User,query){const {where,page,limit}=parseQuery(query);const [rows,total]=await Promise.all([User.find(where).select(fields).sort({_id:-1}).skip((page-1)*limit).limit(limit).lean(),User.countDocuments(where)]);return {users:rows.map(safeUser),total,page,limit};}
async function changeBlock({User,AdminGrant,actor,id,blocked,disconnect,Mapping,adminFactory}){
 if(typeof id!=='string'||!ID.test(id)||typeof blocked!=='boolean')return 400;
 if(String(actor).toLowerCase()===id.toLowerCase()||await AdminGrant.exists({account:id}))return 403;
 Mapping=Mapping||require('../models/MatrixAccount');
 adminFactory=adminFactory||require('./matrixAdminService').makeMatrixAdmin;
 const existing=await User.findOne({_id:id}).select('_id isBlocked').lean();
 if(!existing)return 404;
 const update=async()=>User.findOneAndUpdate({_id:id},{$set:blocked?{isBlocked:true,isOnline:false}:{isBlocked:false},$inc:{sessionVersion:1}},{new:true,projection:{_id:1}});
 if(blocked){
  const user=await update();if(!user)return 404;
  await disconnect(String(user._id));
  const mapping=await Mapping.findOne({account:id}).lean();
  if(mapping)await adminFactory().suspend(mapping.matrixUserId,true);
 }else{
  const mapping=await Mapping.findOne({account:id}).lean();
  if(mapping)await adminFactory().suspend(mapping.matrixUserId,false);
  if(!await update())return 404;
 }
 return 200;
}
module.exports={parseQuery,safeUser,listUsers,changeBlock};
