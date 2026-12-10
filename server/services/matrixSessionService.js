'use strict';
const confirmation='REVOKE_MATRIX_DEVICES';
function options(body={},reset=false,env=process.env){
 if(body.matrixAction===undefined&&body.matrixPassword===undefined&&body.matrixConfirmation===undefined)return null;
 // STEP_7G_SESSION_POLICY
 // ManChat credentials alone cannot authorize destructive Matrix recovery in production.
 if(env.NODE_ENV==='production')throw Error('Self-service Matrix recovery unavailable');
 if(body.matrixConfirmation!==confirmation)throw Error('Explicit recovery confirmation required');
 if(!reset&&body.matrixAction==='revoke'&&body.matrixPassword===undefined)return {action:'revoke'};
 const password=body.matrixPassword;
 if(reset&&body.matrixAction==='reset'&&typeof password==='string'&&password.length>=12&&Buffer.byteLength(password,'utf8')<=72&&!password.includes('\0')&&password!==body.password)return {action:'reset',password};
 throw Error('Invalid Matrix session options');
}
async function applyMatrixAction(account,option,{Mapping,adminFactory,env=process.env}={}){
 if(!option)return 'not_requested';
 if(env.NODE_ENV==='production')return 'unconfirmed';
 try{
  Mapping=Mapping||require('../models/MatrixAccount');
  adminFactory=adminFactory||require('./matrixAdminService').makeMatrixAdmin;
  const row=await Mapping.findOne({account}).lean();
  if(!row)return 'not_linked';
  const admin=adminFactory();
  if(option.action==='revoke')await admin.revokeDevices(row.matrixUserId);
  else if(option.action==='reset')await admin.resetPassword(row.matrixUserId,option.password);
  else throw Error('Unsupported action');
  return 'completed';
 }catch{return 'unconfirmed';}
}
module.exports={options,applyMatrixAction};
