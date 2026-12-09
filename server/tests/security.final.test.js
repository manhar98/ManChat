'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const session = require('../utils/sessionSecurity');
const api = require('../middleware/apiSecurity');
const socket = require('../middleware/socketSecurity');
const {validateUpload} = require('../utils/validateUpload');
const {createMonitoring} = require('../middleware/securityMonitoring');
const id = '507f1f77bcf86cd799439011';
function response(){return Object.assign(new EventEmitter(),{locals:{},headers:{},statusCode:200,set(k,v){this.headers[k]=v;return this},status(v){this.statusCode=v;return this},json(v){this.body=v;return this}})}
test('HTTP and socket share account revocation policy',async()=>{
 const claims={id,sv:0,exp:100};let user={_id:id,isPhoneVerified:true,isBlocked:false,sessionVersion:0};
 const s={connected:true,userId:id,data:{securityClaims:claims},once(){},use(){},disconnect(){this.connected=false}};
 const guard=socket.install(s,{User:{findById:()=>({select:()=>({lean:async()=>user})})},allowed:session.allowed,now:()=>1000});
 try{assert(session.allowed(user,claims));await guard.check();assert(s.connected);user={...user,sessionVersion:1};assert(!session.allowed(user,claims));await guard.check();assert(!s.connected)}finally{guard.stop()}
});
test('blocked and unverified accounts never pass session policy',()=>{for(const flags of [{isBlocked:true,isPhoneVerified:true},{isBlocked:false,isPhoneVerified:false}])assert(!session.allowed({_id:id,sessionVersion:0,...flags},{id,sv:0}))});
test('rejected API origin cannot reach downstream handler',()=>{const r=response();api.originGuard('http://localhost:5173')({get:()=> 'https://untrusted.example'},r,()=>assert.fail('unexpected next'));assert.equal(r.statusCode,403)});
test('rate limit response produces minimal monitoring event',()=>{const logs=[];const m=createMonitoring({write:s=>logs.push(JSON.parse(s))});const limit=api.limiter({limit:1,windowMs:60000});for(let i=0;i<2;i++){const req={method:'GET',path:'/api/test',ip:'local-test',headers:{authorization:'secret'}};const r=response();m.request(req,r,()=>limit(req,r,()=>{}));r.emit('finish');if(i===1)assert.equal(r.statusCode,429)}assert.equal(logs.length,1);assert.equal(logs[0].event,'request.rate_limited');assert.deepEqual(Object.keys(logs[0]).sort(),['event','requestId','status','time'])});
test('upload rejection maps to safe global error response',async()=>{const r=response();const m=createMonitoring();let rejected;try{await validateUpload({buffer:Buffer.from('example'),mimetype:'image/png'},{detect:async()=>({ext:'pdf'})})}catch(e){rejected=e}assert.equal(rejected?.statusCode,415);m.error(rejected,{},r,()=>assert.fail());assert.equal(r.statusCode,415);assert.equal(r.body.message,'Unsupported content')});
test('database readiness failure stays private and uncacheable',()=>{const r=response();createMonitoring({ready:()=>{throw Error('private connection detail')}}).health({},r);assert.equal(r.statusCode,503);assert.equal(r.headers['Cache-Control'],'no-store');assert.deepEqual(r.body,{success:false,status:'unavailable'})});
