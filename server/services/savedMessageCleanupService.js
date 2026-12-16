const mongoose = require("mongoose");

const SavedMessage = require("../models/SavedMessage");

const {
  inspectDeletedMedia,
} = require("./savedDeletedMediaService");

const CLEANUP_INTERVAL = 5 * 60 * 1000;
const RETRY_DELAY = 10 * 60 * 1000;
const BATCH_SIZE = 20;

function createDeletedCleanupWorker({
  batchSize = BATCH_SIZE,
  isConnected = () =>
    mongoose.connection.readyState === 1,

  findItems = async cutoff =>
    SavedMessage.find({
      deletedAt: {
        $ne: null,
        $lte: cutoff,
      },
      updatedAt: { $lte: cutoff },
    })
      .read("primary")
      .sort({ updatedAt: 1, _id: 1 })
      .limit(batchSize)
      .lean(),

  inspect = inspectDeletedMedia,
  executeMedia = null,
  shouldContinue = () => true,

  removeNote = async item =>
    SavedMessage.deleteOne({
      _id: item._id,
      owner: item.owner,
      deletedAt: { $ne: null },
      messageType: "text",
      attachment: null,
    }),

  defer = async item =>
    SavedMessage.updateOne(
      {
        _id: item._id,
        owner: item.owner,
        deletedAt: { $ne: null },
      },
      {
        $set: {
          updatedAt: new Date(),
        },
      }
    ),
} = {}) {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > BATCH_SIZE) throw new Error("Invalid deleted media batch size");

  let timer = null;
  let running = false;

  async function run() {
    if (running || !isConnected()) {
      return { skipped: true };
    }

    running = true;

    const result = {
      checked: 0,
      cleaned: 0,
      protected: 0,
      reviewPassed: 0,
      failed: 0,
    };

    try {
      const cutoff = new Date(
        Date.now() - RETRY_DELAY
      );

      const items = await findItems(cutoff);

      for (const item of items.slice(0, batchSize)) {
        if (!shouldContinue()) break;
        result.checked++;

        try {
          const decision = await inspect(item);
          if (!shouldContinue()) break;

          if (
            decision.eligible &&
            decision.reason === "TEXT_NOTE"
          ) {
            const removed = await removeNote(item);

            if (removed.deletedCount === 1) {
              result.cleaned++;
            }

            continue;
          }

          if (decision.eligible === true &&
              decision.reason === "REVIEW_PASSED" &&
              typeof executeMedia === "function") {
            const outcome = await executeMedia(item);
            if (outcome?.status === "completed") {
              result.cleaned++;
              continue;
            }
            if (outcome?.status === "protected") {
              result.protected++;
            } else {
              result.failed++;
            }
            await defer(item);
            continue;
          }

          if (decision.eligible) {
            result.reviewPassed++;
          } else {
            result.protected++;
          }

          // Default mode is review only.
          await defer(item);

        } catch {
          result.failed++;
          try { await defer(item); } catch { /* Retain tombstone for retry. */ }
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
              "SAVED MESSAGE CLEANUP REVIEW:",
              result
            );
          }
        })
        .catch(error => {
          console.error(
            "CLEANUP REVIEW ERROR:",
            error.name
          );
        });
    }, CLEANUP_INTERVAL);

    timer.unref?.();

    console.log(
      "Saved Messages Cleanup Review Worker Started"
    );

    return true;
  }

  function stop() {
    if (!timer) return false;

    clearInterval(timer);
    timer = null;

    console.log(
      "Saved Messages Cleanup Review Worker Stopped"
    );

    return true;
  }

  return { run, start, stop };
}

const worker = createDeletedCleanupWorker();

module.exports = {
  createDeletedCleanupWorker,
  cleanupDeletedSavedMessages: worker.run,
  startSavedMessageCleanup: worker.start,
  stopSavedMessageCleanup: worker.stop,
};
