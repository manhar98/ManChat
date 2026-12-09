'use strict';
const ID=/^[a-f0-9]{24}$/i;
const TTL=86400;
function validSecret(secret=process.env.JWT_SECRET){if(typeof secret!=='string'||Buffer.byteLength(secret)<32)throw Error('JWT_SECRET requires at least 32 bytes');return secret;}
function version(user){const v=user.sessionVersion??0;if(!Number.isSafeInteger(v)||v<0)throw Error('Invalid session version');return v;}
function issueToken(user,jwt=require('jsonwebtoken'),secret=validSecret()){
 const id=String(user._id);if(!ID.test(id))throw Error('Invalid account');
 return jwt.sign({id,sv:version(user)},validSecret(secret),{algorithm:'HS256',issuer:'manchat',audience:'manchat-client',expiresIn:TTL});
}
function verifyToken(token,jwt=require('jsonwebtoken'),secret=validSecret()){
 if(typeof token!=='string'||token.length>4096||!/^[-\w]+\.[-\w]+\.[-\w]+$/.test(token))throw Error('Invalid token');
 const p=jwt.verify(token,validSecret(secret),{algorithms:['HS256'],issuer:'manchat',audience:'manchat-client',maxAge:TTL});
 if(!p||typeof p.id!=='string'||!ID.test(p.id)||!Number.isSafeInteger(p.sv)||p.sv<0||!Number.isSafeInteger(p.exp)||!Number.isSafeInteger(p.iat)||p.exp<=p.iat||p.exp-p.iat>TTL||p.iat>Math.floor(Date.now()/1000))throw Error('Invalid claims');return p;
}
function allowed(user,p){return Boolean(user&&String(user._id)===p.id&&user.isBlocked!==true&&user.isPhoneVerified===true&&version(user)===p.sv);}
function bearer(header){if(typeof header!=='string'||!/^Bearer [^\s]+$/.test(header))throw Error('Invalid authorization');return header.slice(7);}
module.exports={validSecret,issueToken,verifyToken,allowed,bearer};
