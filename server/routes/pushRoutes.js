const express = require('express');
const protect = require('../middleware/authMiddleware');
const Subscription = require('../models/PushSubscription');
const { allowedEndpoint, readConfig } = require('../services/webPushService');
const router = express.Router();
router.use(protect);
router.use('/settings', require('./notificationPreferenceRoutes'));
const fail = (res,status,message) => res.status(status).json({success:false,message});
router.get('/public-key', (req,res)=>{
  try {res.set('Cache-Control','no-store').json({success:true,publicKey:readConfig(process.env).publicKey});}
  catch {fail(res,503,'Push notifications are not configured');}
});
router.post('/subscribe', async (req,res)=>{
  const {endpoint,keys,expirationTime=null}=req.body||{};
  if(typeof endpoint!=='string'||!allowedEndpoint(endpoint)||typeof keys?.p256dh!=='string'||typeof keys?.auth!=='string'||keys.p256dh.length!==87||keys.auth.length!==22|| (expirationTime!==null&&(!Number.isFinite(expirationTime)||expirationTime<=Date.now()||expirationTime>8640000000000000))) return fail(res,400,'Invalid push subscription');
  try {
    readConfig(process.env);
    const user=req.user._id;
    const row=new Subscription({user,endpoint,keys:{p256dh:keys.p256dh,auth:keys.auth},expirationTime,lastSeenAt:new Date()});
    await row.validate();
    await Subscription.init();
    await Subscription.updateOne({user,endpoint},{$set:{keys:row.keys.toObject(),expirationTime:row.expirationTime,lastSeenAt:row.lastSeenAt},$setOnInsert:{user,endpoint}},{upsert:true,runValidators:true});
    res.json({success:true});
  } catch(e){if(e.code===11000)return fail(res,409,'Subscription belongs to another account; disable it there first');if(e.name==='ValidationError')return fail(res,400,'Invalid push subscription');return fail(res,503,'Could not save push subscription');}
});
router.post('/unsubscribe',async(req,res)=>{
  const endpoint=req.body?.endpoint;
  if(typeof endpoint!=='string'||!allowedEndpoint(endpoint))return fail(res,400,'Invalid endpoint');
  try{await Subscription.deleteOne({user:req.user._id,endpoint});res.json({success:true});}catch{fail(res,503,'Could not remove subscription');}
});
// Step 11: authenticated current-browser diagnostics. Never return keys/endpoints.
const {createDiagnostics}=require('../services/pushDiagnostics');
const runDiagnostics=createDiagnostics({Subscription,transport:require('web-push')});
for(const [path,send] of [['/diagnostics',false],['/test',true]]) {
  router.post(path,async(req,res)=>{
    res.set('Cache-Control','no-store');
    try {const result=await runDiagnostics(req.user._id,req.body?.endpoint,send);res.status(result.status).json({success:result.status===200,message:result.message});}
    catch {fail(res,503,'Push diagnostics unavailable');}
  });
}
module.exports=router;
