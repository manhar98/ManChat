'use strict';
const {randomBytes,createHash}=require('node:crypto');
const validPhone=phone=>typeof phone==='string'&&/^\d{10}$/.test(phone);
const validPurpose=purpose=>['register','reset-password'].includes(purpose);
const digest=token=>createHash('sha256').update(token,'ascii').digest('hex');
async function issueGrant(OTP,{phone,purpose,otp,now=new Date()}){
  if(!validPhone(phone)||!validPurpose(purpose)||typeof otp!=='string'||!/^\d{6}$/.test(otp))return null;
  const token=randomBytes(32).toString('hex');
  const row=await OTP.findOneAndUpdate({phone,purpose,otp,expiresAt:{$gt:now},isVerified:false},{$set:{isVerified:true,verificationGrantHash:digest(token)}},{new:true});
  return row?token:null;
}
async function consumeGrant(OTP,{phone,purpose,token,now=new Date()}){
  if(!validPhone(phone)||!validPurpose(purpose)||typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return false;
  return Boolean(await OTP.findOneAndDelete({phone,purpose,isVerified:true,expiresAt:{$gt:now},verificationGrantHash:digest(token)}));
}
module.exports={issueGrant,consumeGrant,validPhone};
