'use strict';
const {createHash}=require('node:crypto');
const {localRoom}=require('./matrixRoomIdentity');
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const equal=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
function descriptor(kind,self,id,data){
 if(kind==='personal')return {key:'p:'+ [self,id].sort().join(':'),fingerprint:hash([data.own,data.peer].sort()),users:[data.own,data.peer],own:data.own};
 const marker=JSON.stringify([data.groupId,data.creator,data.onlyAdminsCanSend,data.members.map(m=>[m.user,m.role]).sort((a,b)=>a[0].localeCompare(b[0]))]);
 return {key:'g:'+id,fingerprint:hash(marker),users:data.members.map(m=>m.user),own:data.own,creator:data.creator,marker};
}
function validRoomId(id,env=process.env){return localRoom(id,env);}
function verifyState(state,d){
 if(!Array.isArray(state))throw Error('Room state unavailable');
 const get=t=>state.find(e=>e.type===t&&e.state_key==='');
 const create=get('m.room.create');
 if(!create||!d.users.includes(create.sender)||(d.creator&&create.sender!==d.creator)||create.content?.['m.federate']!==false||get('m.room.encryption')?.content?.algorithm!=='m.megolm.v1.aes-sha2'||get('m.room.join_rules')?.content?.join_rule!=='invite'||get('m.room.history_visibility')?.content?.history_visibility!=='joined')throw Error('Unsafe room');
 const members=state.filter(e=>e.type==='m.room.member');
 if(!equal(members.filter(e=>['join','invite'].includes(e.content?.membership)).map(e=>e.state_key),d.users)||members.some(e=>!d.users.includes(e.state_key))||!members.some(e=>e.state_key===create.sender&&e.content?.membership==='join'))throw Error('Room membership mismatch');
 if(d.marker&&get('org.manchat.group.v1')?.content?.roster!==d.marker)throw Error('Group roster mismatch');
}
async function inspect(id,env=process.env,request=fetch){
 if(!validRoomId(id,env))throw Error('Invalid room ID');
 const b=new URL(require('./matrixAccountService').ownershipConfig(env).origin),token=env.MATRIX_ADMIN_TOKEN;
 if(b.username||b.password||b.search||b.hash||b.pathname!=='/'||!(b.protocol==='https:'||(b.protocol==='http:'&&['localhost','127.0.0.1'].includes(b.hostname)))||!token||!/^[-\x21-\x7e]{1,4096}$/.test(token))throw Error('Invalid server configuration');
 const res=await request(b.origin+'/_synapse/admin/v1/rooms/'+encodeURIComponent(id)+'/state',{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(8000),cache:'no-store'});
 if(!res.ok)throw Error('Room verification unavailable');return (await res.json()).state;
}
async function mapping({Model,d,roomId,inspectState=inspect}){
 await Model.init();const indexes=await Model.collection.indexes();
 if(!['key','roomId'].every(k=>indexes.some(i=>i.unique===true&&Object.keys(i.key).length===1&&i.key[k]===1&&!i.sparse&&!i.partialFilterExpression)))throw Error('Mapping indexes unavailable');
 let row=await Model.findOne({key:d.key}).lean();
 if(row){if(row.fingerprint!==d.fingerprint)throw Error('Membership changed; mapping frozen');if(roomId&&row.roomId!==roomId)throw Error('Canonical room already exists');verifyState(await inspectState(row.roomId),d);return row.roomId;}
 if(roomId===undefined)return null;
 if(!validRoomId(roomId))throw Error('Invalid room ID');
 verifyState(await inspectState(roomId),d);
 try{await Model.create({key:d.key,roomId,fingerprint:d.fingerprint});}catch(e){if(e.code!==11000)throw e;row=await Model.findOne({key:d.key}).lean();if(!row||row.roomId!==roomId||row.fingerprint!==d.fingerprint)throw Error('Canonical room conflict');}
 return roomId;
}
module.exports={descriptor,validRoomId,verifyState,inspect,mapping};
