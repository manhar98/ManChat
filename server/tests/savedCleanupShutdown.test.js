const test=require("node:test");
const assert=require("node:assert/strict");
const {createSavedCleanupRuntime}=require("../services/savedCleanupRuntime");
const {createShutdown}=require("../services/serverLifecycle");

function runtime(options={}){
  return createSavedCleanupRuntime({
    isConnected:()=>true,
    makeDeleted:()=>({run:async()=>({checked:0})}),
    ...options,
  });
}

test("Idle runtime drains immediately",async()=>{
  await runtime().drain();
});
test("Runtime drains an active pass and does not start another after stop",async()=>{
  let release;
  const r=runtime({makeDeleted:()=>({run:()=>new Promise(resolve=>{release=resolve;})})});
  const pass=r.runOnce();
  r.stop();
  let drained=false;
  const wait=r.drain().then(()=>{drained=true;});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(drained,false);
  assert.equal((await r.runOnce()).skipped,true);
  release({checked:1});
  await pass;
  await wait;
  assert.equal(drained,true);
});
test("Failed cleanup pass still releases drain waiters",async()=>{
  let reject;
  const r=runtime({makeDeleted:()=>({run:()=>new Promise((_resolve,fail)=>{reject=fail;})})});
  const pass=r.runOnce();
  r.stop();
  const wait=r.drain();
  reject(Error("simulated DB failure"));
  await pass;
  await wait;
});
test("Shutdown waits for active cleanup before disconnecting MongoDB",async()=>{
  let release;
  const events=[];
  const lifecycle=createShutdown({
    io:{close:callback=>{events.push("io");callback();}},
    mongoose:{disconnect:async()=>events.push("db")},
    drain:()=>new Promise(resolve=>{events.push("drain");release=resolve;}),
    exit:code=>events.push("exit:"+code),
    log:()=>{},timeoutMs:1000,
  });
  const stopping=lifecycle.shutdown();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(events,["io","drain"]);
  assert.equal(lifecycle.isStopping(),true);
  await lifecycle.shutdown();
  release();
  await stopping;
  assert.deepEqual(events,["io","drain","db","exit:0"]);
});
test("Shutdown preserves failure code if draining fails and still closes database",async()=>{
  const events=[];
  const lifecycle=createShutdown({
    io:{close:callback=>callback()},
    mongoose:{disconnect:async()=>events.push("db")},
    drain:async()=>{throw Error("mock drain failure");},
    exit:code=>events.push("exit:"+code),
    log:()=>{},timeoutMs:1000,
  });
  await lifecycle.shutdown();
  assert.deepEqual(events,["db","exit:1"]);
});
