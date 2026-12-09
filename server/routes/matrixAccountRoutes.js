const router=require('express').Router();
const protect=require('../middleware/authMiddleware');
const Mapping=require('../models/MatrixAccount');
const {verifyOwnership}=require('../services/matrixAccountService');
router.use((req,res,next)=>{res.set('Cache-Control','no-store');next();},protect);
router.get('/',async(req,res)=>{try{const row=await Mapping.findOne({account:req.user._id}).lean();return res.json({success:true,matrixUserId:row?.matrixUserId||null});}catch{return res.status(503).json({success:false,message:'Mapping unavailable'});}});
router.post('/',async(req,res)=>{
 let matrixUserId;try{matrixUserId=await verifyOwnership(req.body?.matrixToken);}catch{return res.status(400).json({success:false,message:'Matrix ownership verification failed'});}
 try{
 // Fail closed until unique indexes have been created.
 await Mapping.init();
 const indexes=await Mapping.collection.indexes();
 if(!['account','matrixUserId'].every(k=>indexes.some(i=>i.unique===true&&Object.keys(i.key).length===1&&i.key[k]===1&&!i.sparse&&!i.partialFilterExpression)))return res.status(503).json({success:false,message:'Mapping indexes unavailable'});
 const existing=await Mapping.findOne({account:req.user._id}).lean();
 if(existing)return existing.matrixUserId===matrixUserId?res.json({success:true,matrixUserId}):res.status(409).json({success:false,message:'Account already linked'});
 await require('../services/matrixAdminService').makeMatrixAdmin().assertOrdinary(matrixUserId);
 await Mapping.create({account:req.user._id,matrixUserId});return res.status(201).json({success:true,matrixUserId});
 }catch(e){return res.status(e.code===11000?409:503).json({success:false,message:e.code===11000?'Account already linked':'Mapping unavailable'});}
});
// Authenticated, user-initiated provisioning; existing links stay immutable.
router.post('/provision',async(req,res)=>{
 const {provision}=require('../services/matrixProvisionService');
 const User=require('../models/User');
 const {allowed,verifyToken,bearer}=require('../utils/sessionSecurity');
 const password=req.body?.password;
 if(typeof password!=='string'||password.length<12||Buffer.byteLength(password,'utf8')>72||password.includes('\0'))return res.status(400).json({success:false,message:'Matrix password must have at least 12 characters and at most 72 UTF-8 bytes'});
 try{
  const claims=verifyToken(bearer(req.headers.authorization));
  const assertActive=async()=>{const user=await User.findById(req.user._id).select('-password');if(!allowed(user,claims))throw Error('Account unavailable');};
  await Mapping.init();
  const indexes=await Mapping.collection.indexes();
  if(!['account','matrixUserId'].every(k=>indexes.some(i=>i.unique===true&&Object.keys(i.key).length===1&&i.key[k]===1&&!i.sparse&&!i.partialFilterExpression)))throw Error('Mapping indexes unavailable');
  const result=await provision({account:req.user._id,password,Mapping,assertActive,admin:require('../services/matrixAdminService').makeMatrixAdmin(),serverName:process.env.MATRIX_SERVER_NAME||'manchat.test'});
  return res.status(result.created?201:200).json({success:true,...result});
 }catch{return res.status(503).json({success:false,message:'Provisioning unavailable; check existing link or contact administrator before retrying'});}
});
module.exports=router;
