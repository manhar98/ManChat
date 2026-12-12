const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createNormalMediaGuard} = require('../middleware/normalMediaGuard');
const a='a'.repeat(24), b='b'.repeat(24), c='c'.repeat(24);
const body={mode:'normal',receiverId:b,text:''};
const file={mimetype:'image/png',size:1,buffer:Buffer.from([1])};
async function run(extra={}, {active=true,blocked=false,fail=false}={}) {
  let status,next=0,checks=0;
  const guard=createNormalMediaGuard({activeReceiver:async()=>{checks++;if(fail)throw Error('database');return active;},isEitherBlocked:async()=>blocked});
  await guard({user:{_id:a},body,file,is:()=>true,...extra},{set(k,v){assert.equal(v,'no-store');},status(n){status=n;return this},json(){return this}},()=>next++);
  return {status,next,checks};
}
test('explicit normal media allowed after validated upload',async()=>assert.deepEqual(await run(),{status:undefined,next:1,checks:1}));
test('reject missing auth, wrong content type and malformed fields',async()=>{
  assert.equal((await run({user:null})).status,401);
  for(const extra of [{is:()=>false},{body:{...body,mode:'encrypted'}},{body:{...body,sender:a}},{body:{...body,isVoiceMessage:'true'}},{body:{...body,receiverId:a}},{body:{...body,text:[]}}]) assert.deepEqual(await run(extra),{status:400,next:0,checks:0});
});
test('reject missing, empty, unsupported and oversized files',async()=>{
  for(const f of [null,{...file,size:0},{...file,size:2},{...file,mimetype:'audio/webm'},{...file,mimetype:'text/html'}]) assert.equal((await run({file:f})).status,400);
  const buffer=Buffer.alloc(10*1024*1024+1);assert.equal((await run({file:{...file,buffer,size:buffer.length}})).status,413);
});
test('inactive, blocked and unavailable database denied',async()=>{
  assert.equal((await run({}, {active:false})).status,403);assert.equal((await run({}, {blocked:true})).status,403);assert.equal((await run({}, {fail:true})).status,503);
});
test('route auth and per-user limit before upload; legacy and text routes unchanged',()=>{
 const r=fs.readFileSync(path.join(__dirname,'../routes/messageRoutes.js'),'utf8');
 assert.match(r,/router\.post\("\/normal\/send-media", protect, normalMediaLimit, mediaUpload, normalMediaGuard, sendMediaMessage\)/);
 assert.match(r,/normalMediaLimit = limiter\(\{ limit: 10, windowMs: 60000, key: req => String\(req.user._id\)/);
 assert.match(r,/router\.post\("\/send-media", protect, rejectLegacyWrite\)/);
 assert.match(r,/router\.post\("\/normal\/send", protect, normalTextLimit, normalTextGuard, sendMessage\)/);
});
async function controller({mode='normal',blockAt=0,uploadType='image',dbFail=false,notifyFail=false,emitFail=false}={}) {
 let checks=0,uploads=0,writes=0,cleanup=0,emit=0,status,data;
 const deps={
  '../services/personalMessageNotification':{queuePersonalNotification(){if(notifyFail)throw Error('notification');}},
  mongoose:{isValidObjectId:v=>/^[a-f0-9]{24}$/.test(v)},
  '../models/Message':{async create(doc){writes++;if(dbFail)throw Error('db');return {_id:c,...doc};}},
  '../models/User':{exists:async()=>true,findById:()=>({select:async()=>({_id:b})})},
  '../config/cloudinary':{uploader:{async destroy(id,options){assert.equal(id,'test/private');assert.equal(options.type,'authenticated');cleanup++;}}},
  '../utils/uploadMedia':async()=>{uploads++;return {messageType:uploadType,attachment:{publicId:'test/private',resourceType:'image',fileName:'test.png'}};},
  '../middleware/checkBlocked':{isEitherBlocked:async()=>++checks===blockAt}
 };
 const module={exports:{}};const source=fs.readFileSync(path.join(__dirname,'../controllers/mediaController.js'),'utf8');
 vm.runInNewContext(source,{require:n=>{assert.ok(n in deps,n);return deps[n];},module,console:{error(){}},Buffer});
 await module.exports.sendMediaMessage({body:{...body,mode},user:{_id:a},file,app:{get:()=>({to:id=>({emit(name,item){assert.equal(id,b);assert.equal(name,'new_message');emit++;if(emitFail)throw Error('socket');}})})}}, {status(n){status=n;return this},json(v){data=v;return this;}});
 return {status,data,uploads,writes,cleanup,emit};
}
test('actual controller saves and emits private media',async()=>{const r=await controller();assert.equal(r.status,201);assert.equal(r.data.data.isVoiceMessage,false);assert.equal(r.writes,1);assert.equal(r.emit,1);assert.equal(r.cleanup,0);});
test('wrong mode or blocked contact never uploads',async()=>{for(const args of [{mode:'encrypted'},{blockAt:1}]){const r=await controller(args);assert.equal(r.status,403);assert.equal(r.uploads,0);assert.equal(r.writes,0);}});
test('block during upload prevents save and cleans uncommitted media',async()=>{const r=await controller({blockAt:2});assert.equal(r.status,403);assert.equal(r.uploads,1);assert.equal(r.writes,0);assert.equal(r.cleanup,1);});
test('unexpected uploaded type and write failure clean up',async()=>{for(const args of [{uploadType:'audio'},{dbFail:true}]){const r=await controller(args);assert.ok([400,500].includes(r.status));assert.equal(r.cleanup,1);assert.equal(r.emit,0);}});
test('notification failure never destroys committed media',async()=>{const r=await controller({notifyFail:true,emitFail:true});assert.equal(r.status,201);assert.equal(r.writes,1);assert.equal(r.cleanup,0);});
