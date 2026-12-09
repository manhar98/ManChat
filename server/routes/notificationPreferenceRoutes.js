const express=require('express');
const Preference=require('../models/NotificationPreference');
const Group=require('../models/Group');
const {parseSettings,effectiveSettings,validId}=require('../services/notificationPreference');
const router=express.Router();
router.use((req,res,next)=>{res.set('Cache-Control','no-store');next();});
const fail=(res,status,message)=>res.status(status).json({success:false,message});
async function save(user,update){await Preference.init();try{await Preference.updateOne({user},update,{upsert:true,runValidators:true});}catch(e){if(e.code!==11000)throw e;await Preference.updateOne({user},update,{runValidators:true});}}
router.get('/',async(req,res)=>{try{const user=req.user._id;const [row,groups]=await Promise.all([Preference.findOne({user}).lean(),Group.find({isActive:true,'members.user':user}).select('_id name').sort({name:1}).lean()]);const muted=new Set((row?.mutedGroups||[]).map(String));res.json({success:true,settings:effectiveSettings(row),groups:groups.map(g=>({_id:g._id,name:g.name,muted:muted.has(String(g._id))}))});}catch{fail(res,503,'Could not load notification settings');}});
router.post('/',async(req,res)=>{let settings;try{settings=parseSettings(req.body);}catch(e){return fail(res,400,e.message);}try{await save(req.user._id,{$set:settings});res.json({success:true});}catch{fail(res,503,'Could not save notification settings');}});
router.post('/group',async(req,res)=>{const {groupId,muted}=req.body||{};if(!validId(groupId)||typeof muted!=='boolean')return fail(res,400,'Invalid group settings');try{const user=req.user._id;if(!await Group.exists({_id:groupId,isActive:true,'members.user':user}))return fail(res,404,'Group not found');await save(user,muted?{$addToSet:{mutedGroups:groupId}}:{$pull:{mutedGroups:groupId}});res.json({success:true});}catch{fail(res,503,'Could not save group settings');}});
module.exports=router;
