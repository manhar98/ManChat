const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createNormalMediaGuard} = require('../middleware/normalMediaGuard');
const a='a'.repeat(24), b='b'.repeat(24), c='c'.repeat(24);
const body={mode:'normal-voice',receiverId:b,text:''};
const file={mimetype:'audio/webm',size:1,buffer:Buffer.from([1])};
async function run(extra={}, {active=true,blocked=false,fail=false}={}) {
  let status,next=0,checks=0;
  const guard=createNormalMediaGuard({voice:true,activeReceiver:async()=>{checks++;if(fail)throw Error('database');return active;},isEitherBlocked:async()=>blocked});
  await guard({user:{_id:a},body,file,is:()=>true,...extra},{set(k,v){assert.equal(v,'no-store');},status(n){status=n;return this},json(){return this}},()=>next++);
  return {status,next,checks};
}
test('explicit voice mode accepted',async()=>assert.deepEqual(await run(),{status:undefined,next:1,checks:1}));
test('voice rejects ordinary media mode, captions, spoofed flags and non-audio',async()=>{
 for(const extra of [{body:{...body,mode:'normal'}},{body:{...body,text:'caption'}},{body:{...body,isVoiceMessage:'true'}},{file:{...file,mimetype:'video/webm'}},{file:{...file,mimetype:'audio/mp4'}}]) assert.equal((await run(extra)).status,400);
});
test('voice rejects unauthenticated, blocked, unavailable or failed contact check',async()=>{
 assert.equal((await run({user:null})).status,401);assert.equal((await run({}, {active:false})).status,403);assert.equal((await run({}, {blocked:true})).status,403);assert.equal((await run({}, {fail:true})).status,503);
});
test('voice rejects oversize before contact access',async()=>{const buffer=Buffer.alloc(10*1024*1024+1);assert.deepEqual(await run({file:{...file,buffer,size:buffer.length}}),{status:413,next:0,checks:0});});
test('voice shares media limiter and uses existing content validation before voice guard',()=>{const s=fs.readFileSync(path.join(__dirname,'../routes/messageRoutes.js'),'utf8');assert.match(s,/router\.post\("\/normal\/send-voice", protect, normalMediaLimit, mediaUpload, normalVoiceGuard, sendMediaMessage\)/);assert.match(s,/isEitherBlocked, voice: true/);});
async function controller({mode='normal-voice',blockAt=0,uploadType='audio',dbFail=false,notifyFail=false,emitFail=false}={}) {
 let checks=0,uploads=0,writes=0,cleanup=0,emit=0,status,data;
 const deps={
  '../services/personalMessageNotification':{queuePersonalNotification(){if(notifyFail)throw Error('notification');}},
  mongoose:{isValidObjectId:v=>/^[a-f0-9]{24}$/.test(v)},
  '../models/Message':{async create(doc){writes++;if(dbFail)throw Error('db');return {_id:c,...doc};}},
  '../models/User':{exists:async()=>true,findById:()=>({select:async()=>({_id:b})})},
  '../config/cloudinary':{uploader:{async destroy(id,options){assert.equal(id,'test/private');assert.equal(options.type,'authenticated');cleanup++;}}},
  '../utils/uploadMedia':async()=>{uploads++;return {messageType:uploadType,attachment:{publicId:'test/private',resourceType:'video',fileName:'voice.webm'}};},
  '../middleware/checkBlocked':{isEitherBlocked:async()=>++checks===blockAt}
 };
 const module={exports:{}};const source=fs.readFileSync(path.join(__dirname,'../controllers/mediaController.js'),'utf8');
 vm.runInNewContext(source,{require:n=>{assert.ok(n in deps,n);return deps[n];},module,console:{error(){}},Buffer});
 await module.exports.sendMediaMessage({body:{...body,mode},user:{_id:a},file,app:{get:()=>({to:id=>({emit(name,item){assert.equal(id,b);assert.equal(name,'new_message');emit++;if(emitFail)throw Error('socket');}})})}}, {status(n){status=n;return this},json(v){data=v;return this;}});
 return {status,data,uploads,writes,cleanup,emit};
}
test('actual controller persists voice and emits only after save',async()=>{const r=await controller();assert.equal(r.status,201);assert.equal(r.data.data.isVoiceMessage,true);assert.equal(r.data.data.messageType,'audio');assert.equal(r.writes,1);assert.equal(r.emit,1);assert.equal(r.cleanup,0);});
test('non-audio upload and block during upload never save voice',async()=>{for(const args of [{uploadType:'video'},{blockAt:2}]){const r=await controller(args);assert.ok([400,403].includes(r.status));assert.equal(r.writes,0);assert.equal(r.cleanup,1);assert.equal(r.emit,0);}});
test('voice DB failure cleans upload; notification error preserves saved voice',async()=>{const r=await controller({dbFail:true});assert.equal(r.status,500);assert.equal(r.cleanup,1);const ok=await controller({notifyFail:true,emitFail:true});assert.equal(ok.status,201);assert.equal(ok.cleanup,0);});
