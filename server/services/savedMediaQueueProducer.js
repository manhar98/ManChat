const SavedUploadTracking = require(
  "../models/SavedUploadTracking"
);

const {
  enqueueSavedMediaCleanup,
} = require("./savedMediaCleanupQueue");

async function enqueueConfirmedFailedUploads() {
  const collection =
    SavedUploadTracking.db.collection(
      require("../models/SavedMediaCleanup")
        .collection.name
    );

  const items = await SavedUploadTracking.aggregate([
    {
      $match: {
        status: "recovery_pending",
        cleanupCompletedAt: null,
        providerCompletedAt: {
          $type: "date",
          $lte: new Date(),
        },
        leaseUntil: { $lte: new Date() },
        savedMessageId: null,
        completedAt: null,
      },
    },
    {
      $lookup: {
        from: collection.collectionName,
        let: {
          assetId: "$publicId",
          assetType: "$resourceType",
        },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  {
                    $eq: [
                      "$publicId",
                      "$$assetId",
                    ],
                  },
                  {
                    $eq: [
                      "$resourceType",
                      "$$assetType",
                    ],
                  },
                ],
              },
            },
          },
          { $limit: 1 },
        ],
        as: "existingJobs",
      },
    },
    {
      $match: {
        "existingJobs.0": { $exists: false },
      },
    },
    {
      $sort: { leaseUntil: 1, _id: 1 },
    },
    { $limit: 20 },
  ]).read("primary");

  let queued = 0;

  for (const item of items) {
    await enqueueSavedMediaCleanup({
      owner: item.owner,
      publicId: item.publicId,
      resourceType: item.resourceType,
      reason: "database_save_failed",
    });

    queued++;
  }

  return { queued };
}

module.exports = {
  enqueueConfirmedFailedUploads,
};
