const test=require('node:test');const assert=require('node:assert/strict');
const {createGroupNotifier}=require('../services/groupMessageNotification');
const a='a'.repeat(24),b='b'.repeat(24),c='c'.repeat(24),g='d'.repeat(24),m='e'.repeat(24);
function setup(){const msg={_id:m,sender:a,group:g,createdAt:new Date(1000),messageType:'text'};const members=[a,b,c].map(user=>({user,joinedAt:new Date(500)}));const users=[a,b,c].map(_id=>({_id}));const records=[],sent=[];const query=x=>({select(){return this},lean:async()=>x});const Group={findOne:()=>query({members}),exists:async()=>true};const Notification={init:async()=>{},create:async r=>{if(records.some(x=>x.recipient===r.recipient&&x.eventKey===r.eventKey))throw {code:11000};records.push(r)}};const push={sendToUser:async(u,t)=>{sent.push([u,t]);return {sent:1}}};const notify=createGroupNotifier({Group,User:{find:()=>query(users)},Notification,getPush:()=>push,now:()=>2000});return {msg,members,users,records,sent,Group,push,notify};}
test('only recipients and correct metadata',async()=>{const s=setup();await s.notify(s.msg);assert.deepEqual(s.sent,[[b,'group_message'],[c,'group_message']]);assert.deepEqual(s.records[0],{recipient:b,sender:a,group:g,type:'group_message',eventKey:`group_message:${m}`});});
test('duplicate',async()=>{const s=setup();await s.notify(s.msg);assert.equal((await s.notify(s.msg)).duplicate,2);assert.equal(s.sent.length,2)});
test('late joiner',async()=>{const s=setup();s.members[1].joinedAt=new Date(1500);await s.notify(s.msg);assert.deepEqual(s.sent.map(x=>x[0]),[c])});
test('removed member',async()=>{const s=setup();s.Group.exists=async q=>q.$and[1].members.$elemMatch.user!==b;await s.notify(s.msg);assert.deepEqual(s.sent.map(x=>x[0]),[c])});
test('blocked sender',async()=>{const s=setup();s.users[0].blockedUsers=[{user:b}];await s.notify(s.msg);assert.deepEqual(s.sent.map(x=>x[0]),[c])});
test('blocked receiver',async()=>{const s=setup();s.users[1].blockedUsers=[{user:a}];await s.notify(s.msg);assert.deepEqual(s.sent.map(x=>x[0]),[c])});
test('muted sender',async()=>{const s=setup();s.users[1].mutedChats=[{user:a,isPermanent:true}];await s.notify(s.msg);assert.deepEqual(s.sent.map(x=>x[0]),[c])});
test('expired mute',async()=>{const s=setup();s.users[1].mutedChats=[{user:a,mutedUntil:new Date(1500)}];await s.notify(s.msg);assert.equal(s.sent.length,2)});
test('system message excluded',async()=>{const s=setup();await s.notify({...s.msg,messageType:'system'});assert.equal(s.sent.length,0)});
test('failure isolated',async()=>{const s=setup();s.push.sendToUser=async u=>{if(u===b)throw Error('failed');return {sent:1}};const r=await s.notify(s.msg);assert.equal(r.failed,1);assert.equal(r.sent,1)});
