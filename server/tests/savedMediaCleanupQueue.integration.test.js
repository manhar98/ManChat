const test = require("node:test");
const assert = require("node:assert/strict");
const dns = require("node:dns");
const { randomUUID } = require("node:crypto");

dns.setServers(["8.8.8.8", "8.8.4.4"]);

require("dotenv").config({ quiet: true });

const mongoose = require("mongoose");

const SavedMediaCleanup = require(
  "../models/SavedMediaCleanup"
);

const {
  MAX_ATTEMPTS,
  enqueueSavedMediaCleanup,
  claimCleanupJob,
  completeCleanupJob,
  protectCleanupJob,
  retryCleanupJob,
  recoverExhaustedJobs,
} = require("../services/savedMediaCleanupQueue");

test("Persistent cleanup queue integration", async t => {

  const TEST_DB =
    "mc_test_" + randomUUID().replace(/-/g, "").slice(0, 24);

  const owner = new mongoose.Types.ObjectId();

  const asset = {
    publicId: "man-chat/media/test-" + randomUUID(),
    resourceType: "raw",
    owner,
    reason: "database_save_failed",
  };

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

    await SavedMediaCleanup.init();

    await SavedMediaCleanup.createIndexes();

    console.log("TEST DATABASE CONNECTION: PASS");

    // TEST 1
    await t.test("Persistent job creation", async () => {

      const job =
        await enqueueSavedMediaCleanup(asset);

      assert.ok(job._id);
      assert.equal(job.status, "pending");
      assert.equal(job.attempts, 0);

    });

    // TEST 2
    await t.test("Duplicate jobs blocked", async () => {

      await Promise.all([
        enqueueSavedMediaCleanup(asset),
        enqueueSavedMediaCleanup(asset),
        enqueueSavedMediaCleanup(asset),
      ]);

      const count =
        await SavedMediaCleanup.countDocuments({
          publicId: asset.publicId,
        });

      assert.equal(count, 1);

    });

    // TEST 3
    await t.test("Future job cannot be claimed", async () => {

      const job = await claimCleanupJob();

      assert.equal(job, null);

    });

    // TEST 4
    await t.test("Concurrent claim has one winner", async () => {

      await SavedMediaCleanup.updateOne(
        { publicId: asset.publicId },
        {
          $set: {
            nextRetryAt: new Date(Date.now() - 1000),
          },
        }
      );

      const jobs = await Promise.all([
        claimCleanupJob(),
        claimCleanupJob(),
        claimCleanupJob(),
      ]);

      const claimed = jobs.filter(Boolean);

      assert.equal(claimed.length, 1);
      assert.equal(claimed[0].status, "processing");
      assert.equal(claimed[0].attempts, 1);
      assert.ok(claimed[0].lockToken);

    });

    // TEST 5
    await t.test("Invalid lock cannot complete job", async () => {

      const job = await SavedMediaCleanup.findOne({
        publicId: asset.publicId,
      });

      const result = await completeCleanupJob({
        _id: job._id,
        lockToken: randomUUID(),
      });

      assert.equal(result.modifiedCount, 0);

    });

    // TEST 6
    await t.test("Failed job scheduled for retry", async () => {

      const job = await SavedMediaCleanup.findOne({
        publicId: asset.publicId,
      });

      const result = await retryCleanupJob(job);

      assert.equal(result.modifiedCount, 1);

      const updated =
        await SavedMediaCleanup.findById(job._id);

      assert.equal(updated.status, "pending");
      assert.equal(updated.lockToken, null);

      assert.ok(
        updated.nextRetryAt.getTime() > Date.now()
      );

    });

    // TEST 7
    await t.test("Expired job lock recovered", async () => {

      await SavedMediaCleanup.updateOne(
        { publicId: asset.publicId },
        {
          $set: {
            status: "processing",
            lockedUntil: new Date(Date.now() - 1000),
            lockToken: randomUUID(),
          },
        }
      );

      const recovered = await claimCleanupJob();

      assert.ok(recovered);
      assert.equal(recovered.status, "processing");
      assert.equal(recovered.attempts, 2);

    });

    // TEST 8
    await t.test("Referenced file job protected", async () => {

      const job = await SavedMediaCleanup.findOne({
        publicId: asset.publicId,
      });

      const result = await protectCleanupJob(job);

      assert.equal(result.modifiedCount, 1);

      const updated =
        await SavedMediaCleanup.findById(job._id);

      assert.equal(updated.status, "protected");

      assert.equal(await claimCleanupJob(), null);

    });

    // TEST 9
    await t.test("Successful cleanup completion", async () => {

      const asset2 = {
        ...asset,
        publicId: "man-chat/media/test-" + randomUUID(),
      };

      await enqueueSavedMediaCleanup(asset2);

      await SavedMediaCleanup.updateOne(
        { publicId: asset2.publicId },
        {
          $set: {
            nextRetryAt: new Date(Date.now() - 1000),
          },
        }
      );

      const job = await claimCleanupJob();

      assert.ok(job);

      const result = await completeCleanupJob(job);

      assert.equal(result.modifiedCount, 1);

      const updated =
        await SavedMediaCleanup.findById(job._id);

      assert.equal(updated.status, "completed");
      assert.ok(updated.completedAt);
      assert.equal(updated.lockToken, null);

    });

    // TEST 10
    await t.test("Maximum attempts enforced", async () => {

      const asset3 = {
        ...asset,
        publicId: "man-chat/media/test-" + randomUUID(),
      };

      const job =
        await enqueueSavedMediaCleanup(asset3);

      await SavedMediaCleanup.updateOne(
        { _id: job._id },
        {
          $set: {
            status: "processing",
            attempts: MAX_ATTEMPTS,
            lockedUntil: new Date(Date.now() - 1000),
            lockToken: randomUUID(),
          },
        }
      );

      await recoverExhaustedJobs();

      const updated =
        await SavedMediaCleanup.findById(job._id);

      assert.equal(updated.status, "failed");
      assert.equal(updated.lockToken, null);

      assert.equal(await claimCleanupJob(), null);

    });

  } finally {

    try {
      if (
        mongoose.connection.readyState === 1 &&
        mongoose.connection.name === TEST_DB
      ) {
        await mongoose.connection.dropDatabase();

        console.log("TEMPORARY TEST DATABASE: REMOVED");
      }

    } finally {
      await mongoose.disconnect();
    }

  }

});