'use strict';
function makeMatrixAdmin(env=process.env, request=globalThis.fetch){
 // STEP_7G_ADMIN_POLICY
 const production=env.NODE_ENV==='production';
 if(production && (!env.MATRIX_BASE_URL || !env.MATRIX_SERVER_NAME))throw Error('Matrix production configuration missing');
 let base;
 try{base=new URL(env.MATRIX_BASE_URL||'http://127.0.0.1:8008');}catch{throw Error('Unsafe Matrix base URL');}
 if(production && (base.protocol!=='https:' || ![base.origin,base.origin+'/'].includes(env.MATRIX_BASE_URL)))throw Error('Unsafe Matrix production origin');
 if(base.username||base.password||base.search||base.hash||base.pathname!=='/'||!(base.protocol==='https:'||(base.protocol==='http:'&&['127.0.0.1','localhost'].includes(base.hostname))))throw Error('Unsafe Matrix base URL');
 const server=env.MATRIX_SERVER_NAME||'manchat.test', token=env.MATRIX_ADMIN_TOKEN;
 if(production && !/^[a-zA-Z0-9.-]+(?::[0-9]+)?$/.test(server))throw Error('Invalid Matrix server name');
 if(!token||!/^[!-~]{1,4096}$/.test(token))throw Error('Matrix admin configuration missing');
 function validate(id){if(typeof id!=='string'||!/^@[a-z0-9._=/-]+:[a-zA-Z0-9.:-]+$/.test(id)||id.slice(id.indexOf(':')+1)!==server)throw Error('Invalid local Matrix identity');return encodeURIComponent(id);}
 async function call(path,method='GET',body){const response=await request(base.origin+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(8000)});if(!response.ok)throw Error('Matrix admin operation failed');return response.json();}
 async function assertOrdinary(id){const info=await call('/_synapse/admin/v2/users/'+validate(id));if(info.name!==id||info.admin!==false||info.deactivated!==false)throw Error('Matrix account not eligible');}
 async function createOrdinary(id,password){
  if(typeof password!=='string'||password.length<12||Buffer.byteLength(password,'utf8')>72||password.includes('\0'))throw Error('Invalid Matrix password');
  const path='/_synapse/admin/v2/users/'+validate(id);
  const opts={headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(8000)};
  const existing=await request(base.origin+path,{...opts,method:'GET'});
  if(existing.status!==404)throw Error('Matrix identity not available');
  const absent=await existing.json();if(absent.errcode!=='M_NOT_FOUND')throw Error('Matrix identity lookup failed');
  const created=await request(base.origin+path,{...opts,method:'PUT',body:JSON.stringify({password,admin:false})});
  if(created.status!==201)throw Error('Matrix creation not confirmed');
 }
 async function listDeviceIds(id){
  const result=await call('/_synapse/admin/v2/users/'+validate(id)+'/devices');
  if(!Array.isArray(result.devices)||result.total!==result.devices.length||result.devices.length>1000||result.devices.some(d=>d.user_id!==id||typeof d.device_id!=='string'||!d.device_id||d.device_id.length>255))throw Error('Invalid device list');
  return [...new Set(result.devices.map(d=>d.device_id))];
 }
 async function revokeDevices(id){
  await assertOrdinary(id);
  const devices=await listDeviceIds(id);
  if(devices.length)await call('/_synapse/admin/v2/users/'+validate(id)+'/delete_devices','POST',{devices});
  if((await listDeviceIds(id)).length)throw Error('Matrix devices still present');
 }
 async function resetPassword(id,password){
  if(typeof password!=='string'||password.length<12||Buffer.byteLength(password,'utf8')>72||password.includes('\0'))throw Error('Invalid Matrix password');
  await assertOrdinary(id);
  await call('/_synapse/admin/v1/reset_password/'+validate(id),'POST',{new_password:password,logout_devices:true});
  if((await listDeviceIds(id)).length)throw Error('Matrix devices still present');
 }
 return {assertOrdinary,createOrdinary,revokeDevices,resetPassword,async suspend(id,blocked){if(typeof blocked!=='boolean')throw Error('Invalid suspension state');await assertOrdinary(id);await call('/_synapse/admin/v1/suspend/'+validate(id),'PUT',{suspend:blocked});}};
}
module.exports={makeMatrixAdmin};
