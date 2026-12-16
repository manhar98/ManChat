const mongoose = require("mongoose");
const { randomUUID } = require("node:crypto");

const DeletionLock = require(
  "../models/SavedMediaDeletionLock"
);

const {
  isDedicatedSavedAsset,
} = require("../utils/savedMediaAssetIdentity");

const LOCK_DURATION = 5 * 60 * 1000;

function validateIdentity({
  owner,
  publicId,
  resourceType,
}) {
  if (!/^[a-f0-9]{24}$/i.test(String(owner))) {
    throw new Error("Invalid deletion owner");
  }

  if (!isDedicatedSavedAsset(publicId, resourceType)) {
    throw new Error("Invalid dedicated deletion asset");
  }

  return true;
}

function createDeletionLockService({
  Model = DeletionLock,
  now = Date.now,
  generateToken = randomUUID,
} = {}) {

  async function acquire(identity) {
    validateIdentity(identity);

    const currentTime = now();

    const lockToken = generateToken();

    try {
      const lock = await Model.findOneAndUpdate(
        {
          publicId: identity.publicId,
          resourceType: identity.resourceType,
          owner: identity.owner,

          lockedUntil: {
            $lte: new Date(currentTime),
          },
        },
        {
          $set: {
            lockToken,

            lockedUntil: new Date(
              currentTime + LOCK_DURATION
            ),
          },

          $setOnInsert: {
            owner: new mongoose.Types.ObjectId(
              String(identity.owner)
            ),

            publicId: identity.publicId,
            resourceType: identity.resourceType,
          },
        },
        {
          upsert: true,
          returnDocument: "after",
          runValidators: true,
        }
      );

      return lock;

    } catch (error) {

      // Another worker already owns this asset lock.
      if (error.code === 11000) {
        return null;
      }

      throw error;
    }
  }

  function lockFilter(lock, active = true) {
    if (
      !lock?._id ||
      !/^[a-f0-9]{24}$/i.test(String(lock._id)) ||
      typeof lock.lockToken !== "string" ||
      !lock.lockToken
    ) {
      throw new Error("Invalid deletion lock");
    }

    validateIdentity(lock);

    const filter = {
      _id: lock._id,
      owner: lock.owner,
      publicId: lock.publicId,
      resourceType: lock.resourceType,
      lockToken: lock.lockToken,
    };

    if (active) {
      filter.lockedUntil = {
        $gt: new Date(now()),
      };
    }

    return filter;
  }

  async function verify(lock) {
    return Boolean(
      await Model.exists(lockFilter(lock))
    );
  }

  async function renew(lock) {
    const result = await Model.updateOne(
      lockFilter(lock),
      {
        $set: {
          lockedUntil: new Date(
            now() + LOCK_DURATION
          ),
        },
      }
    );

    return result.matchedCount === 1;
  }

  async function release(lock) {
    const result = await Model.deleteOne(
      lockFilter(lock, false)
    );

    return result.deletedCount === 1;
  }

  return {
    acquire,
    verify,
    renew,
    release,
  };
}

const service = createDeletionLockService();

module.exports = {
  LOCK_DURATION,
  validateIdentity,
  createDeletionLockService,
  acquireDeletionLock: service.acquire,
  verifyDeletionLock: service.verify,
  renewDeletionLock: service.renew,
  releaseDeletionLock: service.release,
};
