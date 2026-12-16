const test=require("node:test");
const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const {readCleanupMode,createRestrictedDestroy,createConfiguredSavedCleanupRuntime,verifySavedCleanupIndexes}=require("../services/savedCleanupActivation");
const ack="DELETE_CONFIRMED_SAVED_MEDIA";
const publicId="man-chat/media/saved-v2/"+randomUUID();
const options={resource_type:"image",type:"authenticated",invalidate:true};
test("Default release mode is review",()=>assert.equal(readCleanupMode({}),"review"));
test("Explicit review ignores acknowledgement",()=>assert.equal(readCleanupMode({MANCHAT_SAVED_MEDIA_CLEANUP_MODE:"review",MANCHAT_SAVED_MEDIA_CLEANUP_ACK:ack}),"review"));
test("Unknown cleanup mode fails closed",()=>assert.throws(()=>readCleanupMode({MANCHAT_SAVED_MEDIA_CLEANUP_MODE:"true"}),/Invalid/));
test("Active requires exact acknowledgement",()=>{
  assert.throws(()=>readCleanupMode({MANCHAT_SAVED_MEDIA_CLEANUP_MODE:"active"}),/acknowledgment/);
  assert.throws(()=>readCleanupMode({MANCHAT_SAVED_MEDIA_CLEANUP_MODE:"active",MANCHAT_SAVED_MEDIA_CLEANUP_ACK:"yes"}),/acknowledgment/);
});
test("Review never loads deletion provider",()=>{
  const r=createConfiguredSavedCleanupRuntime({env:{},makeRuntime:o=>o,getUploader:()=>{throw Error("unexpected");}});
  assert.deepEqual(r,{allowDeletion:false});
});
test("Acknowledged active mode starts bounded runtime",()=>{
  const r=createConfiguredSavedCleanupRuntime({
    env:{MANCHAT_SAVED_MEDIA_CLEANUP_MODE:"active",MANCHAT_SAVED_MEDIA_CLEANUP_ACK:ack},
    makeRuntime:o=>o,getUploader:()=>({destroy:async()=>({result:"ok"})}),
  });
  assert.equal(r.allowDeletion,true);
  assert.equal(r.batchSize,1);
  assert.equal(typeof r.destroy,"function");
});
test("Restricted provider passes only approved fields",async()=>{
  let called=0;
  const destroy=createRestrictedDestroy({async destroy(id,o){called++;assert.equal(id,publicId);assert.deepEqual(o,options);return {result:"ok"};}});
  assert.deepEqual(await destroy(publicId,{...options,unused:"ignore"}),{result:"ok"});
  assert.equal(called,1);
});
test("Restricted provider rejects legacy, diagnostic, malformed and non-authenticated assets",async()=>{
  let called=0;
  const destroy=createRestrictedDestroy({async destroy(){called++;}});
  for(const id of ["man-chat/media/"+randomUUID(),"man-chat/diagnostics/cleanup-"+randomUUID(),"man-chat/media/saved-v2/bad"]){
    await assert.rejects(()=>destroy(id,options),/Unsafe/);
  }
  await assert.rejects(()=>destroy(publicId,{...options,type:"upload"}),/Unsafe/);
  await assert.rejects(()=>destroy(publicId,{...options,invalidate:false}),/Unsafe/);
  await assert.rejects(()=>destroy(publicId,{...options,resource_type:"raw"}),/Unsafe/);
  assert.equal(called,0);
});

test("Review startup does not inspect deletion indexes",async()=>{
  await verifySavedCleanupIndexes({env:{},models:[]});
});
test("Active startup requires unique full asset indexes",async()=>{
  const env={MANCHAT_SAVED_MEDIA_CLEANUP_MODE:"active",MANCHAT_SAVED_MEDIA_CLEANUP_ACK:ack};
  const good={modelName:"good",collection:{indexes:async()=>[{key:{publicId:1,resourceType:1},unique:true}]}};
  const bad={modelName:"bad",collection:{indexes:async()=>[{key:{publicId:1,resourceType:1},unique:true,sparse:true}]}};
  await verifySavedCleanupIndexes({env,models:[good,good,good]});
  await assert.rejects(()=>verifySavedCleanupIndexes({env,models:[good,bad,good]}),/Required unique/);
});
