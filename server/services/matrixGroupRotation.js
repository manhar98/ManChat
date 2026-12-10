'use strict';
const {createHash}=require('node:crypto');
const {localUser}=require('./matrixRoomIdentity');
const {validRoomId,verifyState,inspect,mapping}=require('./matrixRoomService');
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const locks=new Set();
async function adminCall(id,suffix='',method='GET',body,env=process.env,request=fetch){
 if(!validRoomId(id,env))throw Error('Invalid local room');
 const b=new URL(require('./matrixAccountService').ownershipConfig(env).origin), token=env.MATRIX_ADMIN_TOKEN;
 if(b.username||b.password||b.search||b.hash||b.pathname!=='/'||!(b.protocol==='https:'||(b.protocol==='http:'&&['localhost','127.0.0.1'].includes(b.hostname)))||!token||! /^[\x21-\x7e]{1,4096}$/.test(token))throw Error('Invalid server configuration');
 const r=await request(b.origin+'/_synapse/admin/v1/rooms/'+encodeURIComponent(id)+suffix,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(45000)});
 if(!r.ok)throw Error('Matrix room operation failed');return r.json();
}
function oldState(state,row,d){
 const get=t=>state.find(e=>e.type===t&&e.state_key==='');
 const create=get('m.room.create'),marker=get('org.manchat.group.v1')?.content?.roster;
 if(!create||create.sender!==d.creator||create.content?.['m.federate']!==false||get('m.room.encryption')?.content?.algorithm!=='m.megolm.v1.aes-sha2'||typeof marker!=='string'||hash(marker)!==row.fingerprint||state.some(e=>e.type==='m.room.member'&&!localUser(e.state_key)))throw Error('Old room ownership or state invalid');
}
async function retire(id,row,d,{inspectState=inspect,call=adminCall}={}){
 oldState(await inspectState(id),row,d);
 const result=await call(id,'','DELETE',{block:true,purge:false});
 if(!Array.isArray(result.failed_to_kick_users)||result.failed_to_kick_users.length)throw Error('Room shutdown incomplete');
 const blocked=await call(id,'/block');
 const state=await inspectState(id);
 if(blocked.block!==true||state.some(e=>e.type==='m.room.member'&&['join','invite','knock'].includes(e.content?.membership)))throw Error('Room still accessible');
}
async function groupMapping({Model,d,roomId,rotate=false,expectedOldRoom,refreshDescriptor,inspectState=inspect,retireRoom=retire}){
 if(!d.key.startsWith('g:'))throw Error('Group required');
 await Model.init();const indexes=await Model.collection.indexes();
 if(!['key','roomId'].every(k=>indexes.some(i=>i.unique===true&&Object.keys(i.key).length===1&&i.key[k]===1&&!i.sparse&&!i.partialFilterExpression)))throw Error('Mapping indexes unavailable');
 const row=await Model.findOne({key:d.key}).lean();
 const needs=!!row&&(row.rotationPending===true||row.fingerprint!==d.fingerprint);
 if(!rotate){if(needs){if(roomId!==undefined)throw Error('Room rotation required');return {roomId:null,rotationRequired:true,previousRoomId:d.own===d.creator?row.roomId:null};}return {roomId:await mapping({Model,d,roomId,inspectState}),rotationRequired:false};}
 if(d.own!==d.creator||!needs||!validRoomId(roomId)||expectedOldRoom!==row.roomId||roomId===row.roomId||(row.retiredRoomIds||[]).includes(roomId))throw Error('Invalid rotation');
 if(locks.has(d.key))throw Error('Rotation in progress');locks.add(d.key);
 try{
  const occupied=await Model.findOne({$or:[{roomId},{retiredRoomIds:roomId}]}).lean();if(occupied)throw Error('Room already reserved');
  const current=await refreshDescriptor();if(current.fingerprint!==d.fingerprint||current.own!==d.own)throw Error('Roster changed');
  verifyState(await inspectState(roomId),d);
  const match={key:d.key,roomId:row.roomId,fingerprint:row.fingerprint};
  const frozen=await Model.updateOne(match,{$set:{rotationPending:true}});if(frozen.matchedCount!==1)throw Error('Mapping changed');
  await retireRoom(row.roomId,row,d);
  const final=await refreshDescriptor();if(final.fingerprint!==d.fingerprint||final.own!==d.own)throw Error('Roster changed during rotation');
  verifyState(await inspectState(roomId),d);
  const updated=await Model.updateOne({...match,rotationPending:true},{$set:{roomId,fingerprint:d.fingerprint,rotationPending:false},$addToSet:{retiredRoomIds:row.roomId}});
  if(updated.modifiedCount!==1)throw Error('Mapping changed during rotation');
  return {roomId,rotationRequired:false};
 }finally{locks.delete(d.key);}
}
module.exports={groupMapping,retire,oldState,adminCall};
