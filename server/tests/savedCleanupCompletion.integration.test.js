const dns = require("node:dns");

dns.setServers(["8.8.8.8", "8.8.4.4"]);

const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");

require("dotenv").config({ quiet: true });

const SavedMessage = require("../models/SavedMessage");
const Tracking = require("../models/SavedUploadTracking");
const Queue = require("../models/SavedMediaCleanup");
const Lock = require("../models/SavedMediaDeletionLock");

const {
  createSavedMediaPublicId,
} = require("../utils/savedMediaAssetIdentity");

const {
  finalizeFailedUploadCleanup,
  finalizeDeletedSavedMedia,
} = require("../services/savedCleanupCompletionService");

const {
  enqueueConfirmedFailedUploads,
} = require("../services/savedMediaQueueProducer");

const {
  getStorageUsage,
} = require("../services/savedMessageQuotaService");

const TEST_DB =
  "mc_test_" +
  randomUUID().replace(/-/g, "").slice(0, 24);

async function createFailedUpload({ fenced = true } = {}) {
  const owner = new mongoose.Types.ObjectId();

  const publicId =
    createSavedMediaPublicId("image", "png");

  const tracking = await Tracking.create({
    owner,
    publicId,
    resourceType: "image",
    fileSize: 1024,
    status: "recovery_pending",
    leaseToken: randomUUID(),
    leaseUntil: new Date(Date.now() - 1000),
    providerCompletedAt: new Date(Date.now() - 60000),
    deletionFencedAt: fenced ? new Date(Date.now() - 500) : null,
  });

  const job = await Queue.create({
    owner,
    publicId,
    resourceType: "image",
    reason: "database_save_failed",
    status: "processing",
    attempts: 1,
    lockToken: randomUUID(),
    lockedUntil: new Date(Date.now() + 300000),
  });

  const assetLock = await Lock.create({
    owner,
    publicId,
    resourceType: "image",
    lockToken: randomUUID(),
    lockedUntil: new Date(Date.now() + 300000),
  });

  return { tracking, job, assetLock };
}

async function createDeletedItem({ fenced = true } = {}) {
  const owner = new mongoose.Types.ObjectId();

  const publicId =
    createSavedMediaPublicId("image", "png");

  const item = await SavedMessage.create({
    owner,
    messageType: "image",
    text: "Cleanup transaction test",

    deletedAt: new Date(),

    attachment: {
      publicId,
      resourceType: "image",
      format: "png",
      fileName: "test.png",
      fileSize: 2048,
      mimeType: "image/png",
    },
  });

  const tracking = await Tracking.create({
    owner,
    publicId,
    resourceType: "image",
    fileSize: 2048,
    status: "committed",
    savedMessageId: item._id,
    leaseToken: randomUUID(),
    leaseUntil: new Date(Date.now() - 1000),
    providerCompletedAt: new Date(Date.now() - 60000),
    completedAt: new Date(),
    deletionFencedAt: fenced ? new Date() : null,
  });

  const assetLock = await Lock.create({
    owner, publicId, resourceType: "image",
    lockToken: randomUUID(),
    lockedUntil: new Date(Date.now() + 300000),
  });
  return { item, tracking, owner, assetLock };
}

test("Real cleanup completion transactions", async t => {
  try {
    assert.ok(
      process.env.MONGO_URI,
      "MONGO_URI missing"
    );

    await mongoose.connect(
      process.env.MONGO_URI,
      {
        dbName: TEST_DB,
        serverSelectionTimeoutMS: 15000,
      }
    );

    assert.equal(
      mongoose.connection.name,
      TEST_DB
    );

    await SavedMessage.init();
    await Tracking.init();
    await Queue.init();
    await Lock.init();

    await Tracking.createIndexes();
    await Queue.createIndexes();

    console.log("ISOLATED TEST DATABASE: READY");

    // TEST 1

    await t.test(
      "Failed upload completion is atomic",
      async () => {

        const { tracking, job, assetLock } =
          await createFailedUpload();

        await finalizeFailedUploadCleanup(
          job,
          "ok",
          assetLock
        );

        const updatedTracking =
          await Tracking.findById(tracking._id);

        const updatedJob =
          await Queue.findById(job._id);

        assert.ok(
          updatedTracking.cleanupCompletedAt
        );

        assert.equal(
          updatedTracking.cleanupReason,
          "failed_upload"
        );

        assert.equal(
          updatedJob.status,
          "completed"
        );

        assert.equal(
          updatedJob.lockToken,
          null
        );
      }
    );

    // TEST 2

    await t.test(
      "Wrong queue lock rolls back tracking completion",
      async () => {

        const { tracking, job, assetLock } =
          await createFailedUpload();

        await assert.rejects(
          () => finalizeFailedUploadCleanup(
            {
              ...job.toObject(),
              lockToken: randomUUID(),
            },
            "ok",
          assetLock
        ),
          /Cleanup queue lock lost/
        );

        const updated =
          await Tracking.findById(tracking._id);

        assert.equal(
          updated.cleanupCompletedAt,
          null
        );

        assert.equal(
          (await Queue.findById(job._id)).status,
          "processing"
        );
      }
    );

    // TEST 3

    await t.test(
      "Expired queue lock blocks completion",
      async () => {

        const { tracking, job, assetLock } =
          await createFailedUpload();

        await Queue.updateOne(
          { _id: job._id },
          {
            $set: {
              lockedUntil:
                new Date(Date.now() - 1000),
            },
          }
        );

        await assert.rejects(
          () => finalizeFailedUploadCleanup(
            job,
            "ok",
          assetLock
        ),
          /Cleanup queue lock lost/
        );

        assert.equal(
          (await Tracking.findById(tracking._id))
            .cleanupCompletedAt,
          null
        );
      }
    );

    // TEST 4

    await t.test(
      "Completed upload cannot be queued again",
      async () => {

        const { tracking, job, assetLock } =
          await createFailedUpload();

        await finalizeFailedUploadCleanup(
          job,
          "ok",
          assetLock
        );

        // Simulate completed queue record expiry.
        await Queue.deleteOne({
          _id: job._id,
        });

        await enqueueConfirmedFailedUploads();

        const duplicate = await Queue.exists({
          publicId: tracking.publicId,
          resourceType: tracking.resourceType,
        });

        assert.equal(duplicate, null);
      }
    );

    // TEST 5

    await t.test(
      "Provider not found completes failed cleanup",
      async () => {

        const { tracking, job, assetLock } =
          await createFailedUpload();

        await finalizeFailedUploadCleanup(
          job,
          "not found",
          assetLock
        );

        const updated =
          await Tracking.findById(tracking._id);

        assert.equal(
          updated.cleanupProviderResult,
          "not found"
        );
      }
    );

    await t.test(
      "Missing permanent fence prevents completion",
      async () => {
        const { tracking, job, assetLock } =
          await createFailedUpload({ fenced: false });

        await assert.rejects(
          () => finalizeFailedUploadCleanup(job, "ok", assetLock),
          /Cleanup tracking unavailable/
        );

        assert.equal((await Tracking.findById(tracking._id)).cleanupCompletedAt, null);
        assert.equal((await Queue.findById(job._id)).status, "processing");
      }
    );

    await t.test(
      "Future fence prevents completion",
      async () => {
        const { tracking, job, assetLock } = await createFailedUpload();
        await Tracking.updateOne(
          { _id: tracking._id },
          { $set: { deletionFencedAt: new Date(Date.now() + 600000) } }
        );
        await assert.rejects(
          () => finalizeFailedUploadCleanup(job, "ok", assetLock),
          /Cleanup tracking unavailable/
        );
        assert.equal((await Tracking.findById(tracking._id)).cleanupCompletedAt, null);
        assert.equal((await Queue.findById(job._id)).status, "processing");
      }
    );

    await t.test(
      "Wrong asset lock token prevents completion",
      async () => {
        const { tracking, job, assetLock } = await createFailedUpload();
        await assert.rejects(
          () => finalizeFailedUploadCleanup(job, "ok", {
            ...assetLock.toObject(),
            lockToken: randomUUID(),
          }),
          /Cleanup asset lock lost/
        );
        assert.equal((await Tracking.findById(tracking._id)).cleanupCompletedAt, null);
        assert.equal((await Queue.findById(job._id)).status, "processing");
      }
    );

    await t.test(
      "Expired asset lock prevents direct completion",
      async () => {
        const { tracking, job, assetLock } = await createFailedUpload();
        await Lock.updateOne(
          { _id: assetLock._id },
          { $set: { lockedUntil: new Date(Date.now() - 1000) } }
        );
        await assert.rejects(
          () => finalizeFailedUploadCleanup(job, "ok", assetLock),
          /Cleanup asset lock lost/
        );
        assert.equal((await Tracking.findById(tracking._id)).cleanupCompletedAt, null);
        assert.equal((await Queue.findById(job._id)).status, "processing");
      }
    );

    await t.test(
      "Queue lock failure rolls back asset lock renewal",
      async () => {
        const { tracking, job, assetLock } = await createFailedUpload();
        const original = new Date(Date.now() + 60000);
        await Lock.updateOne({ _id: assetLock._id }, { $set: { lockedUntil: original } });
        await assert.rejects(
          () => finalizeFailedUploadCleanup(
            { ...job.toObject(), lockToken: randomUUID() },
            "ok",
            assetLock
          ),
          /Cleanup queue lock lost/
        );
        assert.equal(
          (await Lock.findById(assetLock._id)).lockedUntil.getTime(),
          original.getTime()
        );
        assert.equal((await Tracking.findById(tracking._id)).cleanupCompletedAt, null);
        assert.equal((await Queue.findById(job._id)).status, "processing");
      }
    );

    await t.test("User-deleted finalizer requires a persistent fence", async () => {
      const { item, tracking, owner, assetLock } = await createDeletedItem({ fenced: false });
      await assert.rejects(
        () => mongoose.connection.transaction(session =>
          finalizeDeletedSavedMedia(item, "ok", session, assetLock)),
        /Committed cleanup tracking unavailable/
      );
      assert.equal((await Tracking.findById(tracking._id)).cleanupCompletedAt,null);
      assert.equal((await getStorageUsage(owner)).usedBytes,2048);
      assert.ok(await SavedMessage.exists({_id:item._id}));
    });

    await t.test("User-deleted finalizer requires active asset lock", async () => {
      const { item, tracking, owner, assetLock } = await createDeletedItem();
      await Lock.updateOne({_id:assetLock._id},{$set:{lockedUntil:new Date(Date.now()-1000)}});
      await assert.rejects(
        () => mongoose.connection.transaction(session =>
          finalizeDeletedSavedMedia(item, "ok", session, assetLock)),
        /Deleted media asset lock lost/
      );
      assert.equal((await Tracking.findById(tracking._id)).cleanupCompletedAt,null);
      assert.equal((await getStorageUsage(owner)).usedBytes,2048);
    });

    // TEST 6

    await t.test(
      "Deleted file completion releases storage quota",
      async () => {

        const { item, tracking, owner, assetLock } =
          await createDeletedItem();

        const before =
          await getStorageUsage(owner);

        assert.equal(before.usedBytes, 2048);
        assert.equal(before.itemCount, 1);

        await mongoose.connection.transaction(
          async session => {

            await finalizeDeletedSavedMedia(
              item,
              "ok",
              session,
                assetLock
              );
          }
        );

        const after =
          await getStorageUsage(owner);

        assert.equal(after.usedBytes, 0);
        assert.equal(after.itemCount, 0);

        assert.equal(
          await SavedMessage.findById(item._id),
          null
        );

        const updated =
          await Tracking.findById(tracking._id);

        assert.equal(
          updated.cleanupReason,
          "user_deleted"
        );

        assert.ok(updated.cleanupCompletedAt);
      }
    );

    // TEST 7

    await t.test(
      "Transaction failure preserves file and quota",
      async () => {

        const { item, tracking, owner, assetLock } =
          await createDeletedItem();

        await assert.rejects(
          () => mongoose.connection.transaction(
            async session => {

              await finalizeDeletedSavedMedia(
                item,
                "ok",
                session,
                assetLock
              );

              throw new Error(
                "Simulated transaction failure"
              );
            }
          ),
          /Simulated transaction failure/
        );

        assert.ok(
          await SavedMessage.findById(item._id)
        );

        const updated =
          await Tracking.findById(tracking._id);

        assert.equal(
          updated.cleanupCompletedAt,
          null
        );

        const usage =
          await getStorageUsage(owner);

        assert.equal(usage.usedBytes, 2048);
        assert.equal(usage.itemCount, 1);
      }
    );

    // TEST 8

    await t.test(
      "Active saved file cannot release quota",
      async () => {

        const { item, tracking, assetLock } =
          await createDeletedItem();

        await SavedMessage.updateOne(
          { _id: item._id },
          {
            $set: {
              deletedAt: null,
            },
          }
        );

        await assert.rejects(
          () => mongoose.connection.transaction(
            async session => {

              await finalizeDeletedSavedMedia(
                item,
                "ok",
                session,
                assetLock
              );
            }
          ),
          /Deleted saved message unavailable/
        );

        assert.equal(
          (await Tracking.findById(tracking._id))
            .cleanupCompletedAt,
          null
        );

        assert.ok(
          await SavedMessage.findById(item._id)
        );
      }
    );

  } finally {
    try {
      if (
        mongoose.connection.readyState === 1 &&
        mongoose.connection.name === TEST_DB &&
        /^mc_test_[a-f0-9]{24}$/.test(TEST_DB)
      ) {
        await mongoose.connection.dropDatabase();

        console.log(
          "TEMPORARY TEST DATABASE: REMOVED"
        );
      }
    } finally {
      await mongoose.disconnect();
    }
  }
});
