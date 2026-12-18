const test=require('node:test'),assert=require('node:assert/strict');
const {createNormalMediaGuard}=require('../middleware/normalMediaGuard');
async function check(mimetype,voice=false,blocked=false){
 const guard=createNormalMediaGuard({activeReceiver:async()=>true,isEitherBlocked:async()=>blocked,voice});
 let status=0;
 await guard({is:()=>true,user:{_id:'a'.repeat(24)},body:{mode:voice?'normal-voice':'normal',text:'',receiverId:'b'.repeat(24)},file:{mimetype,size:1,buffer:Buffer.from('x')}},
 {set(){},status(n){status=n;return this},json(){}},()=>{status=200});
 return status;
}
test('guard accepts ordinary audio and respects contact blocks',async()=>{
 for(const mime of ['audio/mpeg','audio/mp3','audio/wav','audio/x-wav']){
  assert.equal(await check(mime),200);
  assert.equal(await check(mime,true),400);
  assert.equal(await check(mime,false,true),403);
 }
});
test('WebM recording remains separate',async()=>{
 assert.equal(await check('audio/webm'),400);
 assert.equal(await check('audio/webm',true),200);
});
async function send(mimetype,detected){
 const fs=require('node:fs'),vm=require('node:vm');
 let status,data,cleaned=0,writes=0;
 const receiverId='b'.repeat(24);
 const mocks={
  '../services/personalMessageNotification':{queuePersonalNotification(){}},
  mongoose:{isValidObjectId:()=>true},
  '../models/Message':{create:async doc=>{writes++;return doc}},
  '../models/User':{exists:async()=>true,findById:()=>({select:async()=>({_id:receiverId})})},
  '../config/cloudinary':{uploader:{destroy:async()=>{cleaned++}}},
  '../utils/uploadMedia':async()=>({messageType:'audio',attachment:{mimeType:detected,resourceType:'video',publicId:'mock'}}),
  '../middleware/checkBlocked':{isEitherBlocked:async()=>false}
 };
 const mod={exports:{}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../controllers/mediaController'),'utf8'),{
  module:mod,require:name=>{assert.ok(Object.hasOwn(mocks,name),name);return mocks[name]},console:{error(){}},Buffer});
 await mod.exports.sendMediaMessage({user:{_id:'a'.repeat(24)},file:{mimetype},body:{receiverId,mode:'normal',text:'Song'},app:{get:()=>null}},
 {status(n){status=n;return this},json(v){data=v}});
 return {status,data,cleaned,writes};
}
test('controller accepts MP3 and WAV as ordinary audio with captions',async()=>{
 for(const pair of [['audio/mp3','audio/mpeg'],['audio/x-wav','audio/wav']]){
  const r=await send(...pair);
  assert.equal(r.status,201);assert.equal(r.data.data.isVoiceMessage,false);assert.equal(r.data.data.text,'Song');assert.equal(r.cleaned,0);
 }
});
test('controller rejects unexpected audio and cleans the mock upload',async()=>{
 for(const pair of [['audio/mpeg','audio/wav'],['image/jpeg','audio/mpeg'],['audio/wav','audio/webm']]){
  const r=await send(...pair);
  assert.equal(r.status,400);assert.equal(r.writes,0);assert.equal(r.cleaned,1);
 }
});
