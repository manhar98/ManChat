const {test}=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const ids=Array.from({length:8},(_,i)=>(i+1).toString(16).padStart(24,'0'));
const [host,a,b,outsider,group,otherGroup,personalId,groupCallId]=ids;
let users, groupRows, groupRecord, personalRecord, lastRecovery;
const q=value=>({select(){return this},async lean(){return value}});
const clone=x=>structuredClone(x);
const Group={findOne(f){const g=groupRows.find(g=>g._id===f._id&&g.isActive&&(!f['members.user']||g.members.some(m=>m.user===f['members.user'])));return q(g||null);}};
const User={find(f){return q(users.filter(u=>f._id.$in.includes(u._id)&&(!f.isBlocked||!u.isBlocked)&&(!f.isPhoneVerified||u.isPhoneVerified)));}};
const GroupCall={MAX_PARTICIPANTS:4,async exists(f){return groupRecord?.group===f.group&&groupRecord.status==='active'?{_id:groupCallId}:null;},async create(x){assert.notEqual(groupRecord?.status,'active');groupRecord={...clone(x),_id:groupCallId};return groupRecord;},async updateOne(f,v){if(groupRecord?._id!==f._id||groupRecord.status!==f.status)return {matchedCount:0};Object.assign(groupRecord,clone(v.$set));return {matchedCount:1};},async updateMany(f,v,o){lastRecovery={f,v,o};return {modifiedCount:0};}};
const Call={async create(x){personalRecord={...clone(x),_id:personalId};return personalRecord;},async updateOne(f,v){if(personalRecord?._id!==f._id||personalRecord.status!==f.status)return {matchedCount:0,modifiedCount:0};Object.assign(personalRecord,clone(v.$set));return {matchedCount:1,modifiedCount:1};}};
let personal,register;
const load=Module._load;
try{Module._load=function(n,p,...args){if(n==='../models/Group')return Group;if(n==='../models/User')return User;if(n==='../models/GroupCall')return GroupCall;if(n==='../models/Call')return Call;if(n==='../middleware/checkBlocked')return {isEitherBlocked:async(x,y)=>users.some(u=>[x,y].includes(u._id)&&u.blockedUsers.some(b=>b.user===(u._id===x?y:x)))};return load.call(this,n,p,...args);};personal=require('../socket/callSignaling');register=require('../socket/groupCallSignaling');}finally{Module._load=load;}
const turn=()=>new Promise(r=>setImmediate(r));
async function setup(){
  users=[host,a,b,outsider].map(_id=>({_id,name:_id,isPhoneVerified:true,isBlocked:false,blockedUsers:[]}));
  groupRows=[group,otherGroup].map(_id=>({_id,isActive:true,members:[host,a,b].map(user=>({user,joinedAt:new Date('2025-01-01')}))}));groupRecord=null;personalRecord=null;
  const sockets=new Map(),rooms=new Map();
  const io={sockets:{sockets,adapter:{rooms}},to(id){const targets=new Set(sockets.has(id)?[id]:rooms.get(id)||[]);return {to(k){for(const s of (sockets.has(k)?[k]:rooms.get(k)||[]))targets.add(s);return this;},except(k){targets.delete(k);return this;},emit(e,d){for(const k of targets)sockets.get(k)?.emit(e,d);}};}};
  function make(userId,suffix){const s={id:`${userId}-${suffix}`,userId,connected:true,events:[],handlers:new Map(),on(e,fn){this.handlers.set(e,[...(this.handlers.get(e)||[]),fn]);},emit(e,d){this.events.push([e,d]);},async send(e,d){const fn=this.handlers.get(e)?.[0];assert.ok(fn,e);let ack;await fn(d,v=>{ack=v});return ack;},disconnect(){this.connected=false;sockets.delete(this.id);rooms.get(userId).delete(this.id);for(const fn of this.handlers.get('disconnect')||[])fn();}};sockets.set(s.id,s);if(!rooms.has(userId))rooms.set(userId,new Set());rooms.get(userId).add(s.id);personal(io,s);register(io,s);return s;}
  const h=make(host,'h'),x=make(a,'a'),x2=make(a,'a2'),y=make(b,'b'),z=make(outsider,'z'),old=make(b,'old');
  for(const s of [h,x,x2,y,z])assert.equal((await s.send('group_call_capabilities',{voice:true})).success,true);
  const req=(s,e,data={})=>s.send('group_call_'+e,{callId:groupCallId,...data});
  const start=(memberIds=[a,b])=>req(h,'start',{groupId:group,memberIds});
  const cleanup=async()=>{for(const s of [...sockets.values()])s.disconnect();for(let i=0;i<5;i++)await turn();};
  return {h,x,x2,y,z,old,io,req,start,cleanup};
}
const count=(s,e)=>s.events.filter(([k])=>k===e).length;
async function scenario(fn){const s=await setup();try{await fn(s);}finally{await s.cleanup();}}
test('start, invitations restricted to capable selected sockets; no signal before accept',()=>scenario(async({h,x,x2,y,z,old,req,start})=>{
 assert.equal((await start()).success,true);assert.equal(groupRecord.participants.length,3);assert.equal(count(h,'group_call_started'),1);for(const s of [x,x2,y])assert.equal(count(s,'group_call_incoming'),1);for(const s of [z,old])assert.equal(count(s,'group_call_incoming'),0);assert.equal((await req(x,'signal',{targetId:host,signal:{type:'offer',sdp:'s'}})).success,false);
}));
test('one accepted device; outsider and other tab denied; pair offer/answer/ICE routed only to target',()=>scenario(async({h,x,x2,y,z,req,start})=>{
 await start();assert.equal((await req(z,'accept')).success,false);const acks=await Promise.all([req(x,'accept'),req(x2,'accept')]);assert.equal(acks.filter(v=>v.success).length,1);assert.equal(count(x2,'group_call_removed'),1);assert.ok(groupRecord.connectedAt);assert.equal((await req(x2,'ice_config')).success,false);assert.equal((await req(h,'ice_config')).success,true);
 assert.equal((await req(x,'signal',{targetId:host,signal:{type:'offer',sdp:'s'}})).success,false);
 assert.equal((await req(h,'signal',{targetId:a,signal:{type:'offer',sdp:'s'}})).success,true);assert.equal(count(x,'group_call_signal'),1);for(const s of [x2,y,z])assert.equal(count(s,'group_call_signal'),0);
 assert.equal((await req(h,'signal',{targetId:a,signal:{type:'offer',sdp:'s'}})).success,false);assert.equal((await req(x,'signal',{targetId:host,signal:{type:'answer',sdp:'s'}})).success,true);assert.equal((await req(x,'signal',{targetId:host,signal:{type:'ice',candidate:{candidate:'x',sdpMLineIndex:0}}})).success,true);assert.equal(count(h,'group_call_signal'),2);
}));
test('reject, release busy reservation, host-only end and duration',()=>scenario(async({h,x,y,req,start})=>{
 await start();await req(x,'accept');assert.equal((await req(y,'reject')).success,true);assert.equal(groupRecord.participants[2].status,'declined');assert.equal((await req(x,'end')).success,false);assert.equal((await req(h,'end')).success,true);assert.equal(groupRecord.status,'ended');assert.equal(groupRecord.participants[1].status,'left');assert.equal(count(x,'group_call_ended'),1);
}));
test('group reservation blocks personal calling; personal reservation blocks group calling',()=>scenario(async({h,x,y,z,req,start})=>{
 await start();assert.equal((await z.send('call_start',{receiverId:host})).success,false);await req(h,'end');assert.equal((await h.send('call_start',{receiverId:a})).success,true);assert.equal((await start()).success,false);await h.send('call_end',{callId:personalId});
}));
test('same group concurrent start serialized by reservation',()=>scenario(async({h,req,start})=>{const acks=await Promise.all([start(),start()]);assert.equal(acks.filter(v=>v.success).length,1);await req(h,'end');}));
test('selected disconnect leaves; other member still connected; last member ends',()=>scenario(async({h,x,y,req,start})=>{await start();await req(x,'accept');await req(y,'accept');x.disconnect();for(let i=0;i<5;i++)await turn();assert.equal(groupRecord.participants[1].status,'left');assert.equal(groupRecord.status,'active');await req(y,'leave');assert.equal(groupRecord.status,'ended');}));
test('block change closes call; removed member cannot accept',()=>scenario(async({h,x,io,req,start})=>{await start();users[1].blockedUsers=[{user:host}];await register.onContactPrivacyChanged(io,host,a);assert.equal(groupRecord.status,'failed');assert.equal(groupRecord.endReason,'blocked');assert.equal((await req(x,'accept')).success,false);}));
test('membership revoked after start fails closed',()=>scenario(async({x,req,start})=>{await start();groupRows[0].members=groupRows[0].members.filter(m=>m.user!==a);assert.equal((await req(x,'accept')).success,false);assert.equal(groupRecord.status,'failed');}));
test('offline/unregistered selected users become missed without ringing old client',()=>scenario(async({x,x2,req,start,h})=>{x.disconnect();x2.disconnect();const r=await start([a]);assert.equal(r.success,true);assert.equal(r.status,'cancelled');assert.equal(groupRecord.participants[1].status,'missed');assert.equal(count(h,'group_call_started'),0);}));
test('malformed and nonmember invitations rejected',()=>scenario(async({h,z,req,start})=>{for(const ids of [[],[host],[a,a],[outsider],[a,b,outsider,host]])assert.equal((await start(ids)).success,false);assert.equal((await req(z,'start',{groupId:group,memberIds:[a]})).success,false);assert.equal(groupRecord,null);}));
test('restart recovery scopes active rows and changes both participant states',async()=>{await register.recoverStaleCalls();assert.deepEqual(lastRecovery.f,{status:'active'});assert.equal(lastRecovery.v.$set.status,'failed');assert.equal(lastRecovery.v.$set.endReason,'server_restart');assert.equal(lastRecovery.o.arrayFilters.length,2);});
test('ring timeout marks unanswered members missed and releases reservations',()=>scenario(async({h,x,x2,y,req,start})=>{
 const real=global.setTimeout;let expire;
 global.setTimeout=(fn,ms,...args)=>{if(ms===30000){expire=fn;return real(()=>{},ms,...args);}return real(fn,ms,...args);};
 try{await start();}finally{global.setTimeout=real;}
 assert.equal(typeof expire,'function');await expire();for(let i=0;i<5;i++)await turn();
 assert.equal(groupRecord.status,'cancelled');assert.equal(groupRecord.endReason,'no_answer');assert.equal(groupRecord.participants[1].status,'missed');assert.equal(count(x,'group_call_removed'),1);assert.equal(count(h,'group_call_ended'),1);
 assert.equal((await start()).success,true);await req(h,'end');
}));
test('four participants and independent six pair negotiation',()=>scenario(async({h,x,y,z,req,start})=>{
 groupRows[0].members.push({user:outsider,joinedAt:new Date('2025-01-01')});await start([a,b,outsider]);for(const s of [x,y,z])assert.equal((await req(s,'accept')).success,true);
 const peers=[h,x,y,z];for(let i=0;i<4;i++)for(let j=i+1;j<4;j++){
  assert.equal((await req(peers[i],'signal',{targetId:peers[j].userId,signal:{type:'offer',sdp:'s'}})).success,true);
  assert.equal((await req(peers[j],'signal',{targetId:peers[i].userId,signal:{type:'answer',sdp:'s'}})).success,true);
 }
 for(const s of peers)assert.equal(count(s,'group_call_signal'),3);await req(h,'end');
}));
