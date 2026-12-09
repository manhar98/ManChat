const router=require('express').Router();
const protect=require('../middleware/authMiddleware');
const User=require('../models/User');
const Key=require('../models/DevicePublicKey');
const {isEitherBlocked}=require('../middleware/checkBlocked');
const {normalizeKey}=require('../services/keyDirectory');
router.use((req,res,next)=>{res.set('Cache-Control','no-store');next();},protect);
const fail=(res,status,message)=>res.status(status).json({success:false,message});
const output=row=>({success:true,key:{kty:row.key.kty,crv:row.key.crv,x:row.key.x,y:row.key.y},fingerprint:row.fingerprint});
router.put('/me',async(req,res)=>{
 if(req.body?.accountId!==String(req.user._id))return fail(res,403,'Account mismatch');
 let entry;try{entry=normalizeKey(req.body?.key);}catch{return fail(res,400,'Invalid public key');}
 try{
  await Key.init();
  let row;try{row=await Key.findOneAndUpdate({account:req.user._id},{$setOnInsert:{account:req.user._id,...entry}},{upsert:true,new:true,setDefaultsOnInsert:true});}catch(e){if(e.code!==11000)throw e;row=await Key.findOne({account:req.user._id});}
  if(!row||row.fingerprint!==entry.fingerprint)return fail(res,409,'A different key is already registered. No automatic replacement.');
  res.json(output(row));
 }catch{return fail(res,503,'Key directory unavailable');}
});
router.get('/:id',async(req,res)=>{
 const id=req.params.id;if(!/^[a-f0-9]{24}$/i.test(id))return fail(res,400,'Invalid account');
 try{if(!await User.exists({_id:id,isBlocked:{$ne:true}})|| (String(req.user._id)!==id.toLowerCase()&&await isEitherBlocked(req.user._id,id)))return fail(res,404,'Key unavailable');
 const row=await Key.findOne({account:id});if(!row)return fail(res,404,'Key unavailable');res.json(output(row));}catch{return fail(res,503,'Key directory unavailable');}
});
module.exports=router;
