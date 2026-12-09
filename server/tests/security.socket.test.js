'use strict';
const test=require('node:test'),assert=require('node:assert/strict');const {install,bucket,EVENTS}=require('../middleware/socketSecurity');const {patch}=require('../../scripts/installSecurityStep4.cjs');
function fixture(){let t=1000,user={_id:'a',sessionVersion:0},mw,disconnect;const s={connected:true,userId:'a',data:{securityClaims:{id:'a',sv:0,exp:100}},once(e,fn){disconnect=fn},use(fn){mw=fn},disconnect(){this.connected=false;disconnect?.()}};const User={findById(){return {select(){return {lean:async()=>user}}}}};const guard=install(s,{User,allowed:(u,c)=>u?.sessionVersion===c.sv,now:()=>t});return {s,guard,send:e=>{let err;mw([e,{}],x=>err=x);return err},time:v=>t=v,user:v=>user=v};}
test('bucket refills and bounds',()=>{let n=0;const b=bucket(2,1,()=>n);assert(b());assert(b());assert(!b());n=1000;assert(b());assert(!b());});
test('known signaling accepted',()=>{const f=fixture();try{for(const e of EVENTS)assert.equal(f.send(e),undefined);}finally{f.guard.stop()}});
test('unknown event disconnects',()=>{const f=fixture();assert(f.send('unknown'));assert(!f.s.connected)});
test('expired session rejects event',()=>{const f=fixture();f.time(100000);assert(f.send('call_signal'));assert(!f.s.connected)});
test('revoked session disconnects at recheck',async()=>{const f=fixture();f.user({_id:'a',sessionVersion:1});await f.guard.check();assert(!f.s.connected)});
test('typing flood disconnects',()=>{const f=fixture();for(let i=0;i<20;i++)assert.equal(f.send('typing'),undefined);assert(f.send('typing'));assert(!f.s.connected)});
test('valid periodic check retains session',async()=>{const f=fixture();try{await f.guard.check();assert(f.s.connected)}finally{f.guard.stop()}});
test('installer rejects incompatible source',()=>assert.throws(()=>patch('anything')));
