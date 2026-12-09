import test from 'node:test';
import assert from 'node:assert/strict';
import {createGroupVideoSession} from '../src/utils/groupVideoSession.js';
const me='1'.repeat(24), other='2'.repeat(24), third='3'.repeat(24), group='4'.repeat(24), call='5'.repeat(24);
const tick=()=>new Promise(r=>setImmediate(r));
function fixture(host=me){let view,exit,acquired=0;const notices=[],sent=[],handlers=new Map();const snap=(status='joined',revision=1)=>({callId:call,groupId:group,hostId:host,callType:'video',status:'active',revision,participants:[{user:me,status},{user:other,status:'joined'},{user:third,status:'joined'}]});
const socket={connected:true,on(e,f){if(!handlers.has(e))handlers.set(e,new Set());handlers.get(e).add(f)},off(e,f){handlers.get(e)?.delete(f)},timeout(){return this},emit(e,d,cb){sent.push(e);if(e.endsWith('_leave')||e.endsWith('_end')){exit=cb;return;}cb(null,{success:true,...(e.endsWith('_rejoin_info')?{available:true,call:snap('left')}:e.endsWith('_rejoin')?snap('joined',2):{})});},fire(e,d){for(const f of handlers.get(e)||[])f(d)}};
const session=createGroupVideoSession({socket,userId:me,request:async()=>({data:{members:[]}}),onView:v=>view=v,onNotice:m=>notices.push(m),acquire:async()=>{acquired++;return {getTracks:()=>[]}},makeMesh:()=>({updateParticipants(){},close(){},handleSignal(){}})});
return {session,socket,snap,notices,sent,get view(){return view},get acquired(){return acquired},ackExit:(err,res)=>exit(err,res)};}
async function join(f){await f.session.open({id:group});assert.ok(f.view.rejoinCall);await f.session.rejoin();await tick();assert.equal(f.view.phase,'active');}
test('rejoin creates media and accepts newer revision',async()=>{const f=fixture();await join(f);assert.equal(f.acquired,1);assert.equal(f.view.snapshot.revision,2);f.session.dispose()});
test('leave blocks reopening until exit acknowledged',async()=>{const f=fixture();await join(f);f.session.leave();await f.session.open({id:group});assert.equal(f.view,null);assert.match(f.notices.at(-1),/closing/);f.ackExit(null,{success:true});await tick();await join(f);assert.equal(f.acquired,2);f.session.dispose()});
test('uncertain exit blocks retry until reconnect',async()=>{const f=fixture();await join(f);f.session.leave();f.ackExit(Error('timeout'));await tick();await f.session.open({id:group});assert.match(f.notices.at(-1),/unknown/);f.socket.fire('disconnect');f.socket.fire('connect');await join(f);f.session.dispose()});
test('non-host cannot emit end',async()=>{const f=fixture(other);await join(f);f.session.end();assert.ok(!f.sent.includes('group_video_call_end'));assert.equal(f.view.phase,'active');f.session.dispose()});
test('host end emits end and clears UI',async()=>{const f=fixture();await join(f);f.session.end();assert.ok(f.sent.includes('group_video_call_end'));assert.equal(f.view,null);f.session.dispose()});
test('old exit ack after reconnect does not block new session',async()=>{const f=fixture();await join(f);f.session.leave();f.socket.fire('disconnect');f.socket.fire('connect');f.ackExit(Error('timeout'));await tick();await join(f);f.session.dispose()});
