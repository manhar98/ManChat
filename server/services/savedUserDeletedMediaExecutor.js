const mongoose = require("mongoose");
const { inspectDeletedMedia } = require("./savedDeletedMediaService");
const { finalizeDeletedSavedMedia } = require("./savedCleanupCompletionService");
const {
  buildDeletedIdentity,
  assertDeletedAssetLock,
  ensureDeletedMediaFence,
} = require("./savedUserDeletedMediaGuard");
const {
  acquireDeletionLock,
  verifyDeletionLock,
  renewDeletionLock,
  releaseDeletionLock,
} = require("./savedMediaDeletionLockService");

// Intentionally not connected to server startup, worker scheduling,
// or a default Cloudinary destroy implementation.
function createUserDeletedMediaExecutor({
  allowDeletion = false,
  inspect = inspectDeletedMedia,
  acquire = acquireDeletionLock,
  verify = verifyDeletionLock,
  renew = renewDeletionLock,
  release = releaseDeletionLock,
  ensureFence = ensureDeletedMediaFence,
  destroy,
  complete = (item, result, lock) =>
    mongoose.connection.transaction(session =>
      finalizeDeletedSavedMedia(item, result, session, lock)
    ),
} = {}) {
  async function run(item) {
    if (allowDeletion !== true) return { status: "disabled" };
    if (typeof destroy !== "function") return { status: "provider_unconfigured" };
    let lock;
    try {
      const identity = buildDeletedIdentity(item);
      const before = await inspect(item);
      if (before?.eligible !== true || before.reason !== "REVIEW_PASSED") {
        return { status: "protected" };
      }
      const candidate = await acquire(identity);
      if (!candidate) return { status: "retry" };
      assertDeletedAssetLock(identity, candidate);
      lock = candidate;
      if (await verify(lock) !== true) return { status: "retry" };
      if (await ensureFence(item, lock) !== true) return { status: "retry" };

      const after = await inspect(item);
      if (after?.eligible !== true || after.reason !== "REVIEW_PASSED") {
        return { status: "protected" };
      }
      if (await renew(lock) !== true || await verify(lock) !== true) {
        return { status: "retry" };
      }
      const result = await destroy(identity.publicId, {
        resource_type: identity.resourceType,
        type: "authenticated",
        invalidate: true,
      });
      if (!["ok", "not found"].includes(result?.result)) return { status: "retry" };
      if (await verify(lock) !== true) return { status: "retry" };
      const final = await complete(item, result.result, lock);
      if (final?.completed !== true) return { status: "retry" };
      return { status: "completed", releasedBytes: final.releasedBytes };
    } catch {
      return { status: "retry" };
    } finally {
      if (lock) {
        try { await release(lock); }
        catch { console.error("DELETED MEDIA LOCK RELEASE FAILED"); }
      }
    }
  }
  return { run };
}
module.exports = { createUserDeletedMediaExecutor };
