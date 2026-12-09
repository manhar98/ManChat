const User=require('../models/User');
const {verifyToken,allowed,bearer}=require('../utils/sessionSecurity');
module.exports=async function protect(req,res,next){
 let p;try{p=verifyToken(bearer(req.headers.authorization));}catch{return res.status(401).json({success:false,message:'Invalid or expired token; please login again'});}
 try{const user=await User.findById(p.id).select('-password');if(!allowed(user,p))return res.status(403).json({success:false,message:'Account or session unavailable; please login again'});req.user=user;}
 catch{return res.status(503).json({success:false,message:'Authentication service unavailable'});}
 return next();
};
