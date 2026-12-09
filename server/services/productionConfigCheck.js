'use strict';
function httpsOrigin(value){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash;}catch{return false;}}
function checkProductionConfig(env){
 const issues=[];
 if(!httpsOrigin(env.CLIENT_URL))issues.push('CLIENT_URL must be an HTTPS origin');
 if(!httpsOrigin(env.MATRIX_BASE_URL))issues.push('MATRIX_BASE_URL must be an HTTPS origin');
 if(!env.MATRIX_ADMIN_TOKEN)issues.push('MATRIX_ADMIN_TOKEN missing');
 if(!env.JWT_SECRET||Buffer.byteLength(env.JWT_SECRET)<32)issues.push('JWT_SECRET must be at least 32 bytes');
 if(!env.MONGO_URI)issues.push('MONGO_URI missing');
 for(const k of Object.keys(env))if(/^VITE_.*(?:SECRET|ADMIN_TOKEN|PRIVATE_KEY|PASSWORD|MONGO_URI)/i.test(k))issues.push('Forbidden client-exposed variable: '+k);
 return issues;
}
module.exports={checkProductionConfig};
