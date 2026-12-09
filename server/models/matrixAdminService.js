'use strict';
function makeMatrixAdmin(env=process.env, request=globalThis.fetch){
 const base=new URL(env.MATRIX_BASE_URL||'http://127.0.0.1:8008');
 if(base.username||base.password||base.search||base.hash||base.pathname!=='/'||!(base.protocol==='https:'||(base.protocol==='http:'&&['127.0.0.1','localhost'].includes(base.hostname))))throw Error('Unsafe Matrix base URL');
 const server=env.MATRIX_SERVER_NAME||'manchat.test', token=env.MATRIX_ADMIN_TOKEN;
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
 return {assertOrdinary,createOrdinary,async suspend(id,blocked){if(typeof blocked!=='boolean')throw Error('Invalid suspension state');await assertOrdinary(id);await call('/_synapse/admin/v1/suspend/'+validate(id),'PUT',{suspend:blocked});}};
}
module.exports={makeMatrixAdmin};
