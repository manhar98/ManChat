const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const SavedMessage = require("../models/SavedMessage");

const SavedUploadTracking = require(
  "../models/SavedUploadTracking"
);

const {
  saveWithQuota,
} = require("../services/savedMessageQuotaService");

const {
  markUploadCommitted,
} = require("../services/savedUploadTrackingService");

const owner = new mongoose.Types.ObjectId();
const savedId = new mongoose.Types.ObjectId();
const trackingId = new mongoose.Types.ObjectId();

test("Media save without tracking rejected", async () => {
  await assert.rejects(
    () => saveWithQuota({
      owner,
      messageType: "image",
      attachment: {
        fileSize: 1024,
      },
    }),
    /tracking required/
  );
});

test("Text note cannot use upload tracking", async () => {
  await assert.rejects(
    () => saveWithQuota(
      {
        owner,
        text: "Test",
        messageType: "text",
      },
      {
        trackingId,
        leaseToken: "test-token",
      }
    ),
    /Invalid text note tracking/
  );
});

test("Commit without transaction blocked", async () => {
  await assert.rejects(
    () => markUploadCommitted(
      trackingId,
      "test-token",
      savedId
    ),
    /transaction required/
  );
});

test("Commit validates asset identity and session", async t => {
  const session = {
    inTransaction: () => true,
  };

  const publicId = "man-chat/media/test-image";

  t.mock.method(
    SavedMessage,
    "findById",
    id => {
      assert.equal(String(id), String(savedId));

      return {
        session(receivedSession) {
          assert.equal(receivedSession, session);
          return this;
        },

        async lean() {
          return {
            owner,
            deletedAt: null,

            attachment: {
              publicId,
              resourceType: "image",
              fileSize: 1024,
            },
          };
        },
      };
    }
  );

  t.mock.method(
    SavedUploadTracking,
    "updateOne",
    async (filter, update, options) => {
      assert.equal(String(filter.owner), String(owner));
      assert.equal(filter.publicId, publicId);
      assert.equal(filter.resourceType, "image");
      assert.equal(filter.fileSize, 1024);

      assert.equal(filter.leaseToken, "test-token");
      assert.deepEqual(filter.status.$in, ["uploaded"]);

      assert.equal(update.$set.status, "committed");
      assert.equal(options.session, session);

      return { matchedCount: 1 };
    }
  );

  assert.equal(
    await markUploadCommitted(
      trackingId,
      "test-token",
      savedId,
      session
    ),
    true
  );
});

test("Expired or mismatched tracking blocks commit", async t => {
  t.mock.method(
    SavedMessage,
    "findById",
    () => ({
      session() {
        return this;
      },

      async lean() {
        return {
          owner,
          attachment: {
            publicId: "man-chat/media/test",
            resourceType: "image",
            fileSize: 1024,
          },
        };
      },
    })
  );

  t.mock.method(
    SavedUploadTracking,
    "updateOne",
    async () => ({ matchedCount: 0 })
  );

  await assert.rejects(
    () => markUploadCommitted(
      trackingId,
      "test-token",
      savedId,
      { inTransaction: () => true }
    ),
    /lease unavailable/
  );
});

test("Missing saved media blocks tracking commit", async t => {
  t.mock.method(
    SavedMessage,
    "findById",
    () => ({
      session() {
        return this;
      },

      async lean() {
        return null;
      },
    })
  );

  await assert.rejects(
    () => markUploadCommitted(
      trackingId,
      "test-token",
      savedId,
      { inTransaction: () => true }
    ),
    /Saved media record unavailable/
  );
});
