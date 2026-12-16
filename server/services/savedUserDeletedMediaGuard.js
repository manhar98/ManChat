const mongoose = require("mongoose");
const SavedMessage = require("../models/SavedMessage");
const Tracking = require("../models/SavedUploadTracking");
const Lock = require("../models/SavedMediaDeletionLock");
const { isDedicatedSavedAsset } = require("../utils/savedMediaAssetIdentity");

function validId(value) {
  return /^[a-f0-9]{24}$/i.test(String(value));
}

function buildDeletedIdentity(item) {
  const a = item?.attachment;
  if (!item || !validId(item._id) || !validId(item.owner) ||
      !(item.deletedAt instanceof Date) || !Number.isFinite(item.deletedAt.getTime()) ||
      !a || !isDedicatedSavedAsset(a.publicId, a.resourceType) ||
      !Number.isSafeInteger(a.fileSize) || a.fileSize < 1 ||
      a.fileSize > 10 * 1024 * 1024 ||
      !["image", "video", "document", "audio"].includes(item.messageType)) {
    throw new Error("Invalid deleted saved media identity");
  }
  return {
    owner: item.owner,
    savedMessageId: item._id,
    publicId: a.publicId,
    resourceType: a.resourceType,
    fileSize: a.fileSize,
    deletedAt: item.deletedAt,
  };
}

function assertDeletedAssetLock(identity, lock) {
  if (!lock || !validId(lock._id) ||
      String(lock.owner) !== String(identity.owner) ||
      lock.publicId !== identity.publicId ||
      lock.resourceType !== identity.resourceType ||
      typeof lock.lockToken !== "string" || !lock.lockToken) {
    throw new Error("Invalid deleted media asset lock");
  }
}

function tombstoneFilter(i) {
  return {
    _id: i.savedMessageId,
    owner: i.owner,
    deletedAt: i.deletedAt,
    "attachment.publicId": i.publicId,
    "attachment.resourceType": i.resourceType,
    "attachment.fileSize": i.fileSize,
  };
}

function trackingFilter(i, now) {
  return {
    owner: i.owner,
    savedMessageId: i.savedMessageId,
    publicId: i.publicId,
    resourceType: i.resourceType,
    fileSize: i.fileSize,
    status: "committed",
    cleanupCompletedAt: null,
    completedAt: { $type: "date", $lte: now },
    providerCompletedAt: { $type: "date", $lte: now },
  };
}

async function renewDeletedLockInTransaction(identity, lock, session, now = new Date()) {
  if (!session?.inTransaction()) throw new Error("Active cleanup transaction required");
  assertDeletedAssetLock(identity, lock);
  const result = await Lock.updateOne(
    {
      _id: lock._id,
      owner: identity.owner,
      publicId: identity.publicId,
      resourceType: identity.resourceType,
      lockToken: lock.lockToken,
      lockedUntil: { $gt: now },
    },
    { $set: { lockedUntil: new Date(now.getTime() + 5 * 60 * 1000) } },
    { session, runValidators: true }
  );
  if (result.matchedCount !== 1) throw new Error("Deleted media asset lock lost");
}

async function ensureDeletedMediaFence(item, lock) {
  const identity = buildDeletedIdentity(item);
  assertDeletedAssetLock(identity, lock);

  return mongoose.connection.transaction(async session => {
    const now = new Date();
    if (identity.deletedAt > now) throw new Error("Invalid future deletion date");
    await renewDeletedLockInTransaction(identity, lock, session, now);

    // Write the exact tombstone in the same transaction. This does not restore it.
    const tombstone = await SavedMessage.updateOne(
      tombstoneFilter(identity),
      { $set: { isPinned: false } },
      { session, runValidators: true }
    );
    if (tombstone.matchedCount !== 1) throw new Error("Deleted saved message unavailable");

    const filter = trackingFilter(identity, now);
    await Tracking.updateOne(
      { ...filter, deletionFencedAt: null },
      { $set: { deletionFencedAt: now } },
      { session, runValidators: true }
    );
    const exists = await Tracking.exists({
      ...filter,
      deletionFencedAt: { $type: "date", $lte: now },
    }).session(session);
    if (!exists) throw new Error("Deleted media fence unavailable");
    return true;
  }, { writeConcern: { w: "majority" } });
}

module.exports = {
  buildDeletedIdentity,
  assertDeletedAssetLock,
  renewDeletedLockInTransaction,
  ensureDeletedMediaFence,
  tombstoneFilter,
};
