const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const express = require('express');
const ids = Array.from({length:7}, (_,i)=>(i+1).toString(16).padStart(24,'0'));
const [host,a,b,c,outsider,group,callId] = ids;
const joinedAt = new Date('2025-01-01');
let groupRow, users, active, voiceActive, rows, seen;
const q = value => ({select(){return this}, sort(v){seen.sort=v;return this},skip(v){seen.skip=v;return this},limit(v){seen.limit=v;return this},async lean(){return value}});
const Group = {findOne(f){seen.group=f;return q(groupRow && f._id===group && groupRow.members.some(m=>m.user===f['members.user']) ? groupRow:null)}};
const User = {find(f){seen.users=f;return q(users.filter(u=>f._id.$in.map(String).includes(u._id)&&!u.isBlocked&&u.isPhoneVerified))}};
const Call = {MAX_PARTICIPANTS:4,async exists(f){seen.exists=f;return active?{_id:callId}:null},findOne(f){seen.call=f;return q(rows[0]||null)},find(f){seen.history=f;return q(rows)},async countDocuments(f){seen.count=f;return rows.length}};
// Substitute only controller database dependencies and auth for isolated tests.
const original = Module._load;
let ctrl, router;
try {
 Module._load = function(name,parent,...args){
   if (name==='../models/Group') return Group;
   if (name==='../models/User') return User;
   if (name==='../models/GroupCall') return {exists:async()=>voiceActive};
   if (name==='../models/GroupVideoCall') return Call;
   if (name==='../middleware/authMiddleware') return (req,res,next)=>{if(!req.headers.authorization)return res.status(401).json({success:false});req.user={_id:host};next()};
   return original.call(this,name,parent,...args);
 };
 ctrl=require('../controllers/groupVideoCallController');router=require('../routes/groupVideoCallRoutes');
} finally {Module._load=original;}
beforeEach(()=>{
 groupRow={_id:group,name:'Test',members:[host,a,b,c].map(user=>({user,joinedAt}))};
 users=[host,a,b,c,outsider].map((_id,i)=>({_id,name:`User ${i}`,isPhoneVerified:true,blockedUsers:[]}));
 active=false;voiceActive=false;rows=[];seen={};
});
async function invoke(fn,{user=host,params={},body={},query={}}={}){
 const req={user:user?{_id:user}:null,params:{groupId:group,...params},body,query};
 const res={code:200,headers:{},setHeader(k,v){this.headers[k]=v},status(n){this.code=n;return this},json(v){this.body=v;return this}};
 await fn(req,res);return res;
}
test('eligible members exclude self, outsider, blocked and unverified; no private fields',async()=>{
 users[1].blockedUsers=[{user:host}];users[2].isPhoneVerified=false;
 const res=await invoke(ctrl.getEligibleMembers);assert.equal(res.code,200);assert.deepEqual(res.body.data.members,[{userId:c,name:'User 3'}]);assert.equal(res.headers['Cache-Control'],'private, no-store');
});
test('nonmember cannot access any API',async()=>{
 for(const fn of [ctrl.getEligibleMembers,ctrl.getActiveCall,ctrl.getGroupCallHistory,ctrl.getGroupCallDetails,ctrl.validateCallRequest]){
 const res=await invoke(fn,{user:outsider,params:{callId},body:{memberIds:[host]}});assert.equal(res.code,404);
 }
});
test('valid preflight returns four participants without DB writes',async()=>{
 const res=await invoke(ctrl.validateCallRequest,{body:{memberIds:[a,b,c]}});assert.equal(res.code,200);assert.deepEqual(res.body.data.participantIds,[host,a,b,c]);assert.deepEqual(seen.exists,{group,status:'active'});
});
test('invalid request sizes, self, duplicate, malformed IDs and voice rejected',async()=>{
 for(const body of [{memberIds:[]},{memberIds:[a,b,c,outsider]},{memberIds:[host]},{memberIds:[a,a]},{memberIds:[{}]},{memberIds:[a],callType:'voice'}]) assert.equal((await invoke(ctrl.validateCallRequest,{body})).code,400);
});
test('nonmember or unavailable selected user rejected',async()=>{
 assert.equal((await invoke(ctrl.validateCallRequest,{body:{memberIds:[outsider]}})).code,403);users[1].isBlocked=true;assert.equal((await invoke(ctrl.validateCallRequest,{body:{memberIds:[a]}})).code,403);
});
test('block between invitees is rejected, with generic error',async()=>{
 users[1].blockedUsers=[{user:b}];const res=await invoke(ctrl.validateCallRequest,{body:{memberIds:[a,b]}});assert.equal(res.code,403);assert.equal(res.body.message,'One or more selected members are unavailable');
});
test('existing active call preflight conflict',async()=>{active=true;assert.equal((await invoke(ctrl.validateCallRequest,{body:{memberIds:[a]}})).code,409)});
test('active lookup uses participant, current tenure constraints',async()=>{
 const res=await invoke(ctrl.getActiveCall);assert.equal(res.body.data,null);assert.deepEqual(seen.call,{group,'participants.user':host,startedAt:{$gte:joinedAt},status:'active'});
});
test('history pagination and final statuses',async()=>{
 rows=[{_id:callId}];const res=await invoke(ctrl.getGroupCallHistory,{query:{page:'2'}});assert.equal(res.body.page,2);assert.equal(seen.skip,30);assert.equal(seen.limit,30);assert.deepEqual(seen.history,seen.count);assert.deepEqual(seen.history.status,{$in:['ended','cancelled','failed']});assert.equal(seen.history['participants.user'],host);
});
test('invalid pages, group ID, call ID and missing auth',async()=>{
 for(const page of ['0','1001','1.2',['1']])assert.equal((await invoke(ctrl.getGroupCallHistory,{query:{page}})).code,400);
 assert.equal((await invoke(ctrl.getActiveCall,{params:{groupId:'bad'}})).code,400);assert.equal((await invoke(ctrl.getGroupCallDetails,{params:{callId:'bad'}})).code,400);assert.equal((await invoke(ctrl.getActiveCall,{user:null})).code,401);
});
test('details scoped to requested group and participant',async()=>{
 assert.equal((await invoke(ctrl.getGroupCallDetails,{params:{callId}})).code,404);assert.equal(seen.call._id,callId);assert.equal(seen.call.group,group);assert.equal(seen.call['participants.user'],host);
});
test('all five routes wired after auth middleware',()=>{
 const stack=router.stack;assert.equal(stack.length,6);assert.equal(typeof stack[0].handle,'function');assert.equal(stack[0].route,undefined);
 assert.deepEqual(stack.slice(1).map(l=>[l.route.path,Object.keys(l.route.methods)[0]]),[['/:groupId/eligible-members','get'],['/:groupId/prepare','post'],['/:groupId/active','get'],['/:groupId/history','get'],['/:groupId/calls/:callId','get']]);
});

test('active voice call blocks video preflight',async()=>{voiceActive=true;assert.equal((await invoke(ctrl.validateCallRequest,{body:{memberIds:[a]}})).code,409)});
