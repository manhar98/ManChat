const test=require("node:test");
const assert=require("node:assert/strict");
const {createSavedCleanupRuntime}=require("../services/savedCleanupRuntime");
const {createDeletedCleanupWorker}=require("../services/savedMessageCleanupService");

const item={_id:"507f1f77bcf86cd799439011",owner:"507f1f77bcf86cd799439012",deletedAt:new Date(),messageType:"image",attachment:{publicId:"example",resourceType:"image"}};
const decision={eligible:true,reason:"REVIEW_PASSED"};

function deleted(options={}){
  let deferred=0;
  const worker=createDeletedCleanupWorker({
    isConnected:()=>true,findItems:async()=>[item],
    inspect:async()=>decision,defer:async()=>{deferred++;},
    ...options,
  });
  return {worker,deferred:()=>deferred};
}

test("Review worker never executes eligible media by default",async()=>{
  const f=deleted();
  const r=await f.worker.run();
  assert.equal(r.reviewPassed,1);
  assert.equal(r.cleaned,0);
  assert.equal(f.deferred(),1);
});
test("Injected executor completion avoids deferral",async()=>{
  let calls=0;
  const f=deleted({executeMedia:async()=>{calls++;return {status:"completed"};}});
  const r=await f.worker.run();
  assert.equal(r.cleaned,1);
  assert.equal(calls,1);
  assert.equal(f.deferred(),0);
});
test("Protected media never invokes executor",async()=>{
  let calls=0;
  const f=deleted({inspect:async()=>({eligible:false,reason:"ASSET_REFERENCED"}),executeMedia:async()=>{calls++;}});
  const r=await f.worker.run();
  assert.equal(r.protected,1);
  assert.equal(calls,0);
  assert.equal(f.deferred(),1);
});
test("Executor retry keeps tombstone deferred",async()=>{
  const f=deleted({executeMedia:async()=>({status:"retry"})});
  const r=await f.worker.run();
  assert.equal(r.cleaned,0);
  assert.equal(r.failed,1);
  assert.equal(f.deferred(),1);
});
test("Executor protection after review keeps tombstone",async()=>{
  const f=deleted({executeMedia:async()=>({status:"protected"})});
  const r=await f.worker.run();
  assert.equal(r.protected,1);
  assert.equal(r.cleaned,0);
  assert.equal(f.deferred(),1);
});
test("Worker defers after executor error",async()=>{
  const f=deleted({executeMedia:async()=>{throw Error("mock error");}});
  const r=await f.worker.run();
  assert.equal(r.failed,1);
  assert.equal(f.deferred(),1);
});
test("Worker stop signal prevents further media execution",async()=>{
  let active=true,calls=0;
  const f=deleted({findItems:async()=>[item,item],shouldContinue:()=>active,
    executeMedia:async()=>{calls++;active=false;return {status:"completed"};}});
  const r=await f.worker.run();
  assert.equal(calls,1);
  assert.equal(r.checked,1);
});

test("Stop during inspection prevents a new deletion operation",async()=>{
  let active=true,calls=0;
  const f=deleted({shouldContinue:()=>active,
    inspect:async()=>{active=false;return decision;},
    executeMedia:async()=>{calls++;return {status:"completed"};}});
  await f.worker.run();
  assert.equal(calls,0);
});

function makeRuntime(options={}){
  return createSavedCleanupRuntime({
    isConnected:()=>true,
    makeDeleted:()=>({run:async()=>({checked:0})}),
    recoverExhausted:async()=>{},
    makeExecutor:()=>({run:async()=>({status:"completed"})}),
    makeFailed:()=>({runOne:async()=>({status:"empty"})}),
    ...options,
  });
}
test("Default runtime does not construct destructive executors",async()=>{
  const runtime=makeRuntime({
    destroy:async()=>{throw Error("unexpected provider");},
    makeExecutor:()=>{throw Error("unexpected executor");},
    makeFailed:()=>{throw Error("unexpected processor");},
  });
  const r=await runtime.runOnce();
  assert.equal(r.mode,"review");
  assert.deepEqual(r.failedJobs,[]);
});
test("Enabled runtime requires explicit provider",()=>{
  assert.throws(()=>makeRuntime({allowDeletion:true}),/Explicit cleanup provider required/);
});
test("Runtime batch is bounded",async()=>{
  let calls=0;
  const runtime=makeRuntime({allowDeletion:true,destroy:async()=>({result:"ok"}),batchSize:3,
    makeFailed:()=>({runOne:async()=>{calls++;return {status:"completed"};}})});
  const r=await runtime.runOnce();
  assert.equal(calls,3);
  assert.equal(r.failedJobs.length,3);
});
test("Empty queue ends batch",async()=>{
  let calls=0;
  const runtime=makeRuntime({allowDeletion:true,destroy:async()=>({result:"ok"}),
    makeFailed:()=>({runOne:async()=>{calls++;return {status:"empty"};}})});
  await runtime.runOnce();
  assert.equal(calls,1);
});
test("Disconnected runtime skips all work",async()=>{
  const runtime=makeRuntime({isConnected:()=>false,makeDeleted:()=>({run:async()=>{throw Error("unexpected work");}})});
  assert.equal((await runtime.runOnce()).skipped,true);
});
test("Runtime blocks overlapping passes",async()=>{
  let finish;
  const runtime=makeRuntime({makeDeleted:()=>({run:()=>new Promise(resolve=>{finish=resolve;})})});
  const first=runtime.runOnce();
  assert.equal((await runtime.runOnce()).skipped,true);
  finish({checked:0});
  await first;
});
test("Stop prevents new failed queue jobs",async()=>{
  let calls=0,runtime;
  runtime=makeRuntime({allowDeletion:true,destroy:async()=>({result:"ok"}),
    makeFailed:()=>({runOne:async()=>{calls++;runtime.stop();return {status:"completed"};}})});
  await runtime.runOnce();
  assert.equal(calls,1);
  assert.equal((await runtime.runOnce()).skipped,true);
});
test("Timer start and stop are idempotent",()=>{
  const runtime=makeRuntime();
  try {
    assert.equal(runtime.start(),true);
    assert.equal(runtime.start(),false);
    assert.equal(runtime.stop(),true);
    assert.equal(runtime.stop(),false);
  }finally{runtime.stop();}
});
