const mongoose = require("mongoose");
const { createDeletedCleanupWorker } = require("./savedMessageCleanupService");
const INTERVAL = 5 * 60 * 1000;
const MAX_BATCH = 20;

function createSavedCleanupRuntime({
  allowDeletion = false,
  destroy,
  batchSize = MAX_BATCH,
  isConnected = () => mongoose.connection.readyState === 1,
  makeDeleted = createDeletedCleanupWorker,
  makeExecutor = options => require("./savedUserDeletedMediaExecutor").createUserDeletedMediaExecutor(options),
  makeFailed = options => require("./savedMediaCleanupProcessor").createCleanupProcessor(options),
  recoverExhausted = () => require("./savedMediaCleanupQueue").recoverExhaustedJobs(),
} = {}) {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > MAX_BATCH) {
    throw new Error("Invalid cleanup runtime batch size");
  }
  const enabled = allowDeletion === true;
  if (enabled && typeof destroy !== "function") {
    throw new Error("Explicit cleanup provider required");
  }
  let timer = null, running = false, stopped = false;
  let drainWaiters = [];
  const executor = enabled ? makeExecutor({allowDeletion:true,destroy}) : null;
  const failed = enabled ? makeFailed({allowDeletion:true,destroy}) : null;
  const deleted = makeDeleted({
    batchSize,
    executeMedia: executor ? item => executor.run(item) : null,
    shouldContinue: () => !stopped && isConnected(),
  });

  async function runOnce() {
    if (stopped || running || !isConnected()) return {skipped:true};
    running=true;
    const result={mode:enabled?"enabled":"review",deleted:null,failedJobs:[],failedPassError:false};
    try {
      try { result.deleted=await deleted.run(); }
      catch { result.deleted={error:true}; }
      if (!enabled || stopped || !isConnected()) return result;
      try {
        await recoverExhausted();
        for(let i=0;i<batchSize && !stopped && isConnected();i++){
          const job=await failed.runOne();
          result.failedJobs.push(job?.status || "unknown");
          if (!job || !["completed","protected","retry"].includes(job.status)) break;
        }
      } catch { result.failedPassError=true; }
      return result;
    } finally {
      running=false;
      const waiters=drainWaiters;
      drainWaiters=[];
      for(const resolve of waiters) resolve();
    }
  }
  function start(){
    if(timer || running) return false;
    stopped=false;
    timer=setInterval(()=>{
      runOnce().then(r=>{
        if((r.deleted?.checked || 0)>0 || (r.failedJobs?.length || 0)>0 || r.failedPassError || r.deleted?.error)
          console.log("SAVED CLEANUP RUNTIME:",r);
      }).catch(()=>console.error("SAVED CLEANUP RUNTIME ERROR"));
    },INTERVAL);
    timer.unref?.();
    console.log("Saved Cleanup Runtime Started:",enabled?"enabled":"review-only");
    return true;
  }
  function stop(){
    const active=Boolean(timer);
    stopped=true;
    if(timer) clearInterval(timer);
    timer=null;
    return active;
  }
  function drain(){
    if(!running) return Promise.resolve();
    return new Promise(resolve=>drainWaiters.push(resolve));
  }
  return {runOnce,start,stop,drain};
}

// No provider configured. Startup is deliberately review-only.
// No environment switch enables deletion in this release.
const runtime=createSavedCleanupRuntime();
module.exports={
  createSavedCleanupRuntime,
  runSavedCleanupRuntime:runtime.runOnce,
  startSavedCleanupRuntime:runtime.start,
  stopSavedCleanupRuntime:runtime.stop,
  drainSavedCleanupRuntime:runtime.drain,
};
