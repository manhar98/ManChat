const router=require('express').Router();
const protect=require('../middleware/authMiddleware');
const {verifyToken,allowed,bearer}=require('../utils/sessionSecurity');
const Group=require('../models/Group');
const User=require('../models/User');
const Mapping=require('../models/MatrixAccount');
const Model=require('../models/MatrixRoom');
const {descriptor,validRoomId}=require('../services/matrixRoomService');
const {groupMapping}=require('../services/matrixGroupRotation');
router.route('/:id').get(protect,handler).post(protect,handler);
async function handler(req,res){
 res.set('Cache-Control','no-store');
 const id=req.params.id.toLowerCase(),self=String(req.user._id);
 if(!/^[a-f0-9]{24}$/i.test(id))return res.status(400).json({message:'Invalid group'});
 try{
 async function load(){
 const claims=verifyToken(bearer(req.headers.authorization));
 if(claims.id!==self||!allowed(await User.findById(self).select('-password'),claims))throw Error('Session unavailable');
 const g=await Group.findOne({_id:id,isActive:true,'members.user':self}).lean();
 if(!g)throw Error('Group unavailable');
 const ids=g.members.map(m=>String(m.user));
 if(ids.length<2||ids.length>20||new Set(ids).size!==ids.length)throw Error('Invalid roster');
 const users=await User.find({_id:{$in:ids}}).select('_id isBlocked').lean();
 const links=await Mapping.find({account:{$in:ids}}).lean();
 if(users.length!==ids.length||users.some(u=>u.isBlocked)||links.length!==ids.length)throw Error('Members unavailable');
 const members=g.members.map(m=>({user:links.find(l=>String(l.account)===String(m.user))?.matrixUserId,role:m.role}));
 const own=links.find(l=>String(l.account)===self)?.matrixUserId;
 const creator=links.find(l=>String(l.account)===String(g.createdBy))?.matrixUserId;
 if(!own||!creator||!members.some(m=>m.user===creator&&m.role==='admin')||members.some(m=>!m.user||!['admin','member'].includes(m.role))||new Set(members.map(m=>m.user)).size!==ids.length)throw Error('Invalid mapping');
 const data={groupId:String(g._id),own,creator,members,onlyAdminsCanSend:!!g.settings?.onlyAdminsCanSend};
 return data;
 }
 const data=await load();
 if(req.method==='POST'&&data.own!==data.creator)return res.status(403).json({message:'Group creator required'});
 if(req.method==='POST'&&!validRoomId(req.body?.roomId))return res.status(400).json({message:'Invalid room ID'});
 const rotate=req.method==='POST'&&req.body?.rotate===true;
 if(rotate&&req.body?.confirmShutdown!==true)return res.status(400).json({message:'Explicit shutdown confirmation required'});
 const result=await groupMapping({Model,d:descriptor('group',self,id,data),roomId:req.method==='POST'?req.body.roomId:undefined,rotate,expectedOldRoom:req.body?.expectedOldRoom,refreshDescriptor:async()=>descriptor('group',self,id,await load())});
 return res.json({...data,...result});
 }catch{return res.status(503).json({message:'Group verification unavailable'});}
}
module.exports=router;
