const mongoose = require("mongoose");
const SavedMessage = require("../models/SavedMessage");

const {
  markUploadCommitted,
} = require("./savedUploadTrackingService");

const MAX_STORAGE_BYTES = 100 * 1024 * 1024;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ITEMS = 200;

const quotaLockSchema = new mongoose.Schema(
  {
    _id: mongoose.Schema.Types.ObjectId,
    revision: {
      type: Number,
      default: 0,
    },
  },
  { versionKey: false }
);

const QuotaLock =
  mongoose.models.SavedMessageQuotaLock ||
  mongoose.model(
    "SavedMessageQuotaLock",
    quotaLockSchema
  );

class QuotaError extends Error {
  constructor(message) {
    super(message);
    this.name = "QuotaError";
    this.statusCode = 409;
  }
}

// GET STORAGE USAGE
async function getStorageUsage(owner, session) {
  const ownerId = new mongoose.Types.ObjectId(
    String(owner)
  );

  const query = SavedMessage.aggregate([
    {
      $match: {
        owner: ownerId,
      },
    },
    {
      $group: {
        _id: null,
        usedBytes: {
          $sum: {
            $ifNull: [
              "$attachment.fileSize",
              0,
            ],
          },
        },
        itemCount: {
          $sum: 1,
        },
      },
    },
  ]);

  if (session) {
    query.session(session);
  }

  const [result] = await query;

  const usedBytes = result?.usedBytes || 0;
  const itemCount = result?.itemCount || 0;

  return {
    usedBytes,
    limitBytes: MAX_STORAGE_BYTES,

    remainingBytes: Math.max(
      0,
      MAX_STORAGE_BYTES - usedBytes
    ),

    itemCount,
    maxItems: MAX_ITEMS,
    maxFileBytes: MAX_FILE_BYTES,

    remainingItems: Math.max(
      0,
      MAX_ITEMS - itemCount
    ),

    percentage: Math.min(
      100,
      Math.round(
        (usedBytes / MAX_STORAGE_BYTES) * 100
      )
    ),
  };
}

// CHECK STORAGE LIMIT
function assertCapacity(usage, fileBytes = 0) {
  if (
    !Number.isSafeInteger(fileBytes) ||
    fileBytes < 0 ||
    fileBytes > MAX_FILE_BYTES
  ) {
    throw new QuotaError(
      "Maximum file size is 10 MB"
    );
  }

  if (usage.itemCount >= MAX_ITEMS) {
    throw new QuotaError(
      "Maximum 200 saved items allowed"
    );
  }

  if (
    fileBytes > 0 &&
    usage.usedBytes + fileBytes > MAX_STORAGE_BYTES
  ) {
    throw new QuotaError(
      "Storage full. Delete unused files."
    );
  }
}

// TRANSACTION-SAFE SAVE
async function saveWithQuota(fields, tracking = null) {

  // Media must have persistent upload tracking.
  if (
    fields.messageType !== "text" &&
    (!fields.attachment || !tracking)
  ) {
    throw new Error("Media upload tracking required");
  }

  if (
    fields.messageType === "text" &&
    (tracking || fields.attachment)
  ) {
    throw new Error("Invalid text note tracking");
  }

  const owner = new mongoose.Types.ObjectId(
    String(fields.owner)
  );

  try {
    await QuotaLock.updateOne(
      { _id: owner },
      {
        $setOnInsert: {
          revision: 0,
        },
      },
      {
        upsert: true,
      }
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
  }

  const savedMessage =
    await mongoose.connection.transaction(
      async session => {

        await QuotaLock.updateOne(
          { _id: owner },
          {
            $inc: {
              revision: 1,
            },
          },
          { session }
        );

        const usage = await getStorageUsage(
          owner,
          session
        );

        assertCapacity(
          usage,
          fields.attachment?.fileSize || 0
        );

        const item = new SavedMessage({
          ...fields,
          owner,
        });

        await item.save({ session });

        // Commit the tracking record inside
        // the SAME MongoDB transaction.
        if (tracking) {
          await markUploadCommitted(
            tracking.trackingId,
            tracking.leaseToken,
            item._id,
            session
          );
        }

        return item;
      }
    );

  savedMessage.$session(null);

  return savedMessage;
}

module.exports = {
  MAX_STORAGE_BYTES,
  MAX_FILE_BYTES,
  MAX_ITEMS,
  QuotaLock,
  QuotaError,
  getStorageUsage,
  assertCapacity,
  saveWithQuota,
};
