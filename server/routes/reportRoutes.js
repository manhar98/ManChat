const router=require('express').Router();
const protect=require('../middleware/authMiddleware');
const Report=require('../models/ModerationReport');
const User=require('../models/User');const Group=require('../models/Group');
const {submission}=require('../services/adminReports');
router.use((req,res,next)=>{res.set('Cache-Control','no-store');next();},protect);
router.post('/',async(req,res)=>{let data;try{data=submission(req.user._id,req.body);}catch{return res.status(400).json({success:false,message:'Invalid report'});}try{const target=data.kind==='user'?await User.exists({_id:data.target}):await Group.exists({_id:data.target,isActive:true,'members.user':req.user._id});if(!target)return res.status(404).json({success:false,message:'Target unavailable'});if(await Report.countDocuments({reporter:req.user._id,createdAt:{$gte:new Date(Date.now()-86400000)}})>=20)return res.status(429).json({success:false,message:'Daily report limit reached'});await Report.create(data);return res.status(201).json({success:true,accountId:String(req.user._id)});}catch(e){return res.status(e.code===11000?409:503).json({success:false,message:e.code===11000?'Pending report already exists':'Report unavailable'});}});
module.exports=router;
