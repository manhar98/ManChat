const test = require("node:test");
const assert = require("node:assert/strict");
const dns = require("node:dns");
const { randomUUID } = require("node:crypto");

dns.setServers(["8.8.8.8", "8.8.4.4"]);

require("dotenv").config({ quiet: true });

const mongoose = require("mongoose");

const SavedMessage = require("../models/SavedMessage");

const SavedUploadTracking = require(
  "../models/SavedUploadTracking"
);

const {
  QuotaLock,
  saveWithQuota,
  getStorageUsage,
} = require("../services/savedMessageQuotaService");

const {
  prepareUpload,
  markUploading,
  markUploaded,
  markRecoveryPending,
} = require("../services/savedUploadTrackingService");

const TEST_DB =
  "mc_tx_" + randomUUID().replace(/-/g, "").slice(0, 24);

const owner = new mongoose.Types.ObjectId();

function createFields() {
  return {
    owner,
    text: "Transaction test",
    messageType: "image",
    duration: 0,

    attachment: {
      publicId: "man-chat/media/" + randomUUID(),
      resourceType: "image",
      format: "png",
      fileName: "test.png",
      fileSize: 1024,
      mimeType: "image/png",
    },
  };
}

async function createTracking(fields) {
  const tracking = await prepareUpload({
    owner: fields.owner,
    publicId: fields.attachment.publicId,
    resourceType: fields.attachment.resourceType,
    fileSize: fields.attachment.fileSize,
  });

  await markUploading(
    tracking.trackingId,
    tracking.leaseToken
  );

  await markUploaded(
    tracking.trackingId,
    tracking.leaseToken
  );

  return tracking;
}

test("Real saved upload transaction integration", async t => {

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
    await SavedUploadTracking.init();
    await QuotaLock.init();

    await SavedUploadTracking.createIndexes();

    console.log("TEST DATABASE CONNECTION: PASS");

    // TEST 1
    await t.test("Text note still works", async () => {

      const note = await saveWithQuota({
        owner,
        text: "Private test note",
        messageType: "text",
      });

      assert.ok(note._id);
      assert.equal(note.messageType, "text");

    });

    // TEST 2
    await t.test("Media and tracking commit together", async () => {

      const fields = createFields();

      const tracking = await createTracking(fields);

      const item = await saveWithQuota(
        fields,
        tracking
      );

      const record =
        await SavedUploadTracking.findById(
          tracking.trackingId
        );

      assert.equal(record.status, "committed");

      assert.equal(
        String(record.savedMessageId),
        String(item._id)
      );

      assert.ok(record.completedAt);

      assert.ok(
        await SavedMessage.exists({
          _id: item._id,
        })
      );

    });

    // TEST 3
    await t.test("Invalid lease rolls back media save", async () => {

      const fields = createFields();

      const tracking = await createTracking(fields);

      await assert.rejects(
        () => saveWithQuota(
          fields,
          {
            ...tracking,
            leaseToken: randomUUID(),
          }
        ),
        /lease unavailable/
      );

      const count =
        await SavedMessage.countDocuments({
          "attachment.publicId":
            fields.attachment.publicId,
        });

      assert.equal(count, 0);

      const record =
        await SavedUploadTracking.findById(
          tracking.trackingId
        );

      assert.equal(record.status, "uploaded");

    });

    // TEST 4
    await t.test("Wrong asset identity rolls back save", async () => {

      const fields = createFields();

      const tracking = await createTracking(fields);

      const wrongFields = {
        ...fields,
        attachment: {
          ...fields.attachment,
          publicId: "man-chat/media/" + randomUUID(),
        },
      };

      await assert.rejects(
        () => saveWithQuota(wrongFields, tracking),
        /lease unavailable/
      );

      assert.equal(
        await SavedMessage.countDocuments({
          "attachment.publicId":
            wrongFields.attachment.publicId,
        }),
        0
      );

    });

    // TEST 5
    await t.test("Expired upload cannot commit", async () => {

      const fields = createFields();

      const tracking = await createTracking(fields);

      await SavedUploadTracking.updateOne(
        { _id: tracking.trackingId },
        {
          $set: {
            leaseUntil: new Date(Date.now() - 1000),
          },
        }
      );

      await assert.rejects(
        () => saveWithQuota(fields, tracking),
        /lease unavailable/
      );

      assert.equal(
        await SavedMessage.countDocuments({
          "attachment.publicId":
            fields.attachment.publicId,
        }),
        0
      );

    });

    // TEST 6
    await t.test("Recovery pending upload cannot commit", async () => {

      const fields = createFields();

      const tracking = await createTracking(fields);

      await SavedUploadTracking.updateOne(
        { _id: tracking.trackingId },
        {
          $set: {
            leaseUntil: new Date(Date.now() - 1000),
          },
        }
      );

      const record = await markRecoveryPending(
        tracking.trackingId
      );

      assert.equal(record.status, "recovery_pending");

      await assert.rejects(
        () => saveWithQuota(fields, tracking),
        /lease unavailable/
      );

      assert.equal(
        await SavedMessage.countDocuments({
          "attachment.publicId":
            fields.attachment.publicId,
        }),
        0
      );

    });

    // TEST 7
    await t.test("Same tracking cannot commit twice", async () => {

      const fields = createFields();

      const tracking = await createTracking(fields);

      await saveWithQuota(fields, tracking);

      await assert.rejects(
        () => saveWithQuota(fields, tracking),
        /lease unavailable/
      );

      assert.equal(
        await SavedMessage.countDocuments({
          "attachment.publicId":
            fields.attachment.publicId,
        }),
        1
      );

    });

    // TEST 8
    await t.test("Failed transactions do not consume quota", async () => {

      const usage = await getStorageUsage(owner);

      assert.equal(usage.itemCount, 3);
      assert.equal(usage.usedBytes, 2048);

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
