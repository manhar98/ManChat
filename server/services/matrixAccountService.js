const BASE='http://127.0.0.1:8008'; // Local development only
async function verifyOwnership(token,request=globalThis.fetch){
 if(typeof token!=='string'||! /^[!-~]{1,4096}$/.test(token)) throw new Error('Invalid Matrix credential');
 const response=await request(BASE+'/_matrix/client/v3/account/whoami',{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(5000)});
 if(!response.ok) throw new Error('Matrix credential rejected');
 const data=await response.json();
 if(data.is_guest!==false && data.is_guest!==undefined) throw new Error('Guest not allowed');
 if(typeof data.user_id!=='string'||!/^@[a-z0-9._=/-]+:manchat\.test$/.test(data.user_id)||!data.device_id) throw new Error('Unsupported Matrix identity');
 return data.user_id;
}
module.exports={verifyOwnership};
