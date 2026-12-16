const { enqueueConfirmedFailedUploads } = require("./savedMediaQueueProducer");
const mongoose = require("mongoose");

const {
  findExpiredUploads,
  markRecoveryPending,
} = require("./savedUploadTrackingService");

const RECOVERY_INTERVAL = 5 * 60 * 1000;
const BATCH_SIZE = 20;

function createRecoveryWorker({
  isConnected = () =>
    mongoose.connection.readyState === 1,

  findExpired = findExpiredUploads,

  markPending = markRecoveryPending,
} = {}) {

  let timer = null;
  let running = false;

  async function run() {
    if (running || !isConnected()) {
      return { skipped: true };
    }

    running = true;

    const result = {
      checked: 0,
      recovered: 0,
      skipped: 0,
      failed: 0,
    };

    try {
      const items = await findExpired(BATCH_SIZE);

      for (const item of items) {
        result.checked++;

        try {
          const updated = await markPending(item._id);

          if (updated?.status === "recovery_pending") {
            result.recovered++;
          } else {
            result.skipped++;
          }

        } catch {
          result.failed++;
        }
      }

      return result;

    } finally {
      running = false;
    }
  }

  function start() {
    if (timer) return false;

    timer = setInterval(() => {
      run()
        .then(result => {
          if (result.checked > 0) {
            console.log(
              "SAVED UPLOAD RECOVERY:",
              result
            );
          }
        })
        .catch(error => {
          console.error(
            "UPLOAD RECOVERY ERROR:",
            error.name
          );
        });

    }, RECOVERY_INTERVAL);

    timer.unref?.();

    console.log(
      "Saved Upload Recovery Worker Started"
    );

    return true;
  }

  function stop() {
    if (!timer) return false;

    clearInterval(timer);
    timer = null;

    console.log(
      "Saved Upload Recovery Worker Stopped"
    );

    return true;
  }

  return { run, start, stop };
}

const worker = createRecoveryWorker({
  markPending: async id => {
    return markRecoveryPending(id);
  },
});

let queueTimer = null;
let queueRunning = false;

function startQueueProducer() {
  if (queueTimer) return;

  queueTimer = setInterval(async () => {
    if (
      queueRunning ||
      mongoose.connection.readyState !== 1
    ) return;

    queueRunning = true;

    try {
      const result =
        await enqueueConfirmedFailedUploads();

      if (result.queued > 0) {
        console.log("SAVED MEDIA QUEUED:", result.queued);
      }
    } catch (error) {
      console.error("QUEUE PRODUCER ERROR:", error.name);
    } finally {
      queueRunning = false;
    }
  }, RECOVERY_INTERVAL);

  queueTimer.unref?.();
}

function startRecovery() {
  const started = worker.start();

  startQueueProducer();

  return started;
}

function stopRecovery() {
  if (queueTimer) {
    clearInterval(queueTimer);
    queueTimer = null;
  }

  return worker.stop();
}

module.exports = {
  RECOVERY_INTERVAL,
  BATCH_SIZE,
  createRecoveryWorker,
  runSavedUploadRecovery: worker.run,
  startSavedUploadRecovery: startRecovery,
  stopSavedUploadRecovery: stopRecovery,
};
