const router=require('express').Router();
const protect=require('../middleware/authMiddleware');
const User=require('../models/User');
const Mapping=require('../models/MatrixAccount');
const Model=require('../models/MatrixRoom');
const {descriptor,mapping,validRoomId}=require('../services/matrixRoomService');
router.route('/:id').get(protect,handler).post(protect,handler);
async function handler(req,res){
 res.set('Cache-Control','no-store');
 const id=req.params.id.toLowerCase(), self=String(req.user._id);
 if(!/^[a-f0-9]{24}$/i.test(id)||id===self)return res.status(400).json({message:'Invalid contact'});
 try{
 const users=await User.find({_id:{$in:[self,id]}}).select('_id isBlocked blockedUsers').lean();
 const a=users.find(u=>String(u._id)===self),b=users.find(u=>String(u._id)===id);
 if(!a||!b||a.isBlocked||b.isBlocked||[a,b].some((u,i)=>(u.blockedUsers||[]).some(x=>String(x.user)===(i?self:id))))return res.status(403).json({message:'Contact unavailable'});
 const links=await Mapping.find({account:{$in:[self,id]}}).lean();
 const own=links.find(x=>String(x.account)===self)?.matrixUserId,peer=links.find(x=>String(x.account)===id)?.matrixUserId;
 if(!own||!peer||own===peer)return res.status(409).json({message:'Both accounts must be linked'});
 const data={own,peer};
 if(req.method==='POST'&&!validRoomId(req.body?.roomId))return res.status(400).json({message:'Invalid room ID'});
 const roomId=await mapping({Model,d:descriptor('personal',self,id,data),roomId:req.method==='POST'?req.body.roomId:undefined});
 return res.json({...data,roomId});
 }catch{return res.status(503).json({message:'Contact verification unavailable'});}
}
module.exports=router;
