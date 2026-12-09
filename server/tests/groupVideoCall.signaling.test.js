const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const locks=require('../socket/groupMediaLocks');
test('same group cannot be reserved by voice and video concurrently',()=>{const a={},b={};assert.equal(locks.acquire('group',a),true);assert.equal(locks.acquire('group',b),false);locks.release('group',b);assert.equal(locks.acquire('group',b),false);locks.release('group',a);assert.equal(locks.acquire('group',b),true);locks.release('group',b);});
const source=fs.readFileSync(path.join(__dirname,'../socket/groupVideoCallSignaling.js'),'utf8');
function setup(userId='a'.repeat(24)){
 const handlers=new Map();let prepared=0;
 const socket={id:'s1',userId,connected:true,on:(e,f)=>handlers.set(e,f),emit(){}};
 const module={exports:{}};
 vm.runInNewContext(source,{module,require(name){if(name.includes('Controller'))return {prepareGroupVideoCall:async()=>{prepared++;throw Object.assign(Error('Unavailable'),{status:403});}};if(name==='./groupMediaLocks')return locks;return {};},console,Date,Map,Set,Promise,Error,Object,Array,Number,String,setTimeout,clearTimeout,setInterval,clearInterval});
 module.exports({},socket);
 return {handlers,prepared:()=>prepared,call:(event,data)=>new Promise(resolve=>handlers.get(event)(data,resolve))};
}
test('unauthenticated socket gets no handlers',()=>assert.equal(setup('bad').handlers.size,0));
test('video capability registration is explicit',async()=>{const s=setup();assert.equal((await s.call('group_video_call_capabilities',{voice:true})).success,false);assert.equal((await s.call('group_video_call_capabilities',{video:true})).success,true);});
test('start without capability is rejected before database preflight',async()=>{const s=setup();assert.equal((await s.call('group_video_call_start',{})).success,false);assert.equal(s.prepared(),0);});
test('voice call type rejected by video service',async()=>{const s=setup();await s.call('group_video_call_capabilities',{video:true});assert.equal((await s.call('group_video_call_start',{callType:'voice'})).success,false);assert.equal(s.prepared(),0);});
test('video start runs membership preflight',async()=>{const s=setup();await s.call('group_video_call_capabilities',{video:true});assert.equal((await s.call('group_video_call_start',{callType:'video'})).success,false);assert.equal(s.prepared(),1);});
test('unavailable call cannot be joined',async()=>{const s=setup();assert.equal((await s.call('group_video_call_accept',{callId:'b'.repeat(24)})).success,false);});
test('unknown group rejoin discovery returns unavailable',async()=>{const s=setup();await s.call('group_video_call_capabilities',{video:true});assert.equal((await s.call('group_video_call_rejoin_info',{groupId:'b'.repeat(24)})).available,false);});
