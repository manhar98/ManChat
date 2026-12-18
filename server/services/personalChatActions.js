'use strict';
const valid=id=>typeof id==='string'&&/^[a-f0-9]{24}$/.test(id);
function mergeLists(chats,states,people){
  const rows=[...chats];
  const byId=new Map(rows.map(row=>[String(row._id),row]));
  const contacts=new Map(rows.map(({_id,name,phone})=>[String(_id),{_id,name,phone}]));
  const users=new Map(people.map(p=>[String(p._id),p]));
  for(const state of states){
    const id=String(state.peer), person=users.get(id);
    if(state.contact===false)contacts.delete(id);
    else if(person&&state.contact===true)contacts.set(id,{_id:person._id,name:person.name,phone:person.phone});
    if(person&&state.keepEmpty&&!byId.has(id)){
      rows.push({...person,lastMessage:'',lastMessageTime:null,unreadCount:0});
    }
  }
  return {rows,contacts:[...contacts.values()]};
}
async function expand(chats,owner,User){
  const State=require('../models/PersonalChatState');
  const states=await State.find({owner}).select('peer contact keepEmpty').lean();
  const ids=states.filter(x=>x.keepEmpty||x.contact).map(x=>x.peer);
  const people=ids.length?await User.find({_id:{$in:ids},isBlocked:false,isPhoneVerified:true})
    .select('name phone profilePicture lastSeen').lean():[];
  return mergeLists(chats,states,people);
}
function handler({Message,User,State,transaction}){
 return async function manage(req,res){
  res.set('Cache-Control','private, no-store');
  const fail=(n,message)=>res.status(n).json({success:false,message});
  const owner=String(req.user?._id||''),peer=req.params.peer;
  if(!valid(owner))return fail(401,'Sign in again');
  const action=req.body?.action;
  if(!valid(peer)||peer===owner||!['clear','delete','remove','add'].includes(action)||
    Object.keys(req.body).length!==1)return fail(400,'Invalid action');
  const history=action==='delete'||action==='clear';
  try{
    const changed=await transaction(async session=>{
      const pair={$or:[{sender:owner,receiver:peer},{sender:peer,receiver:owner}]};
      const key={_id:owner+':'+peer,owner,peer};
      if(action==='add'){
        if(!await User.exists({_id:peer,isPhoneVerified:true,isBlocked:false}).session(session))return false;
      }else {
        const visible=await Message.exists({...pair,deletedFor:{$ne:owner}}).session(session);
        if(!visible&&!await State.exists({...key,...(history?{keepEmpty:true}:{contact:true})}).session(session))return false;
      }
      if(history){
        await Message.updateMany({...pair,deletedFor:{$ne:owner}},
          {$addToSet:{deletedFor:owner},$pull:{starredBy:owner}},{session,timestamps:false});
        if(action==='delete'){
          const r=await User.updateOne({_id:owner},{$pull:{pinnedChats:{user:peer},archivedChats:{user:peer}}},{session,timestamps:false});
          if(r.matchedCount!==1)throw Error('Owner missing');
        }
      }
      const update=history?{$set:{keepEmpty:action==='clear'},$setOnInsert:{contact:true}}:{$set:{contact:action==='add'}};
      await State.updateOne(key,update,{session,upsert:true,setDefaultsOnInsert:false});
      return true;
    },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'}});
    if(!changed)return fail(404,'Chat or contact unavailable');
    try{req.app.get('io')?.to(owner).emit('personal_list_changed',{peer,action})}catch{}
    return res.json({success:true});
  }catch{return fail(503,'Could not confirm the change. Refresh and check your chat.')}
 };
}
function mount(router,protect,limiter,Message,User){
 const mongoose=require('mongoose');
 const State=require('../models/PersonalChatState');
 router.post('/personal-list/:peer',protect,limiter({limit:15,windowMs:60000,key:req=>String(req.user._id)}),
  handler({Message,User,State,transaction:(fn,options)=>mongoose.connection.transaction(fn,options)}));
}
module.exports={mount,handler,expand,mergeLists};
