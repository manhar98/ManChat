const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const {
  isEligibleForCleanup,
  createCleanupProcessor,
} = require("../services/savedMediaCleanupProcessor");

const {
  createDeletedMediaService,
} = require("../services/savedDeletedMediaService");

const {
  createSavedMediaPublicId,
} = require("../utils/savedMediaAssetIdentity");

const owner = "507f1f77bcf86cd799439011";
const savedId = "507f1f77bcf86cd799439012";

function makeAsset(publicId, resourceType = "image") {
  const job = {
    _id: savedId,
    owner,
    publicId,
    resourceType,
    lockToken: "test-lock",
  };

  const tracking = {
    owner,
    publicId,
    resourceType,
    status: "recovery_pending",
    savedMessageId: null,
    completedAt: null,
    providerCompletedAt: new Date(Date.now() - 60000),
    leaseUntil: new Date(Date.now() - 1000),
  };

  return { job, tracking };
}

test("Dedicated failed image is eligible", () => {
  const { job, tracking } = makeAsset(
    createSavedMediaPublicId("image", "png")
  );

  assert.equal(
    isEligibleForCleanup(job, tracking),
    true
  );
});

test("Legacy image remains protected", () => {
  const { job, tracking } = makeAsset(
    "man-chat/media/" + randomUUID()
  );

  assert.equal(
    isEligibleForCleanup(job, tracking),
    false
  );
});

test("Dedicated PDF is eligible", () => {
  const { job, tracking } = makeAsset(
    createSavedMediaPublicId("raw", "pdf"),
    "raw"
  );

  assert.equal(
    isEligibleForCleanup(job, tracking),
    true
  );
});

test("Malformed dedicated identity rejected", () => {
  const { job, tracking } = makeAsset(
    "man-chat/media/saved-v2/invalid"
  );

  assert.equal(
    isEligibleForCleanup(job, tracking),
    false
  );
});

test("Profile asset cannot be cleaned", () => {
  const { job, tracking } = makeAsset(
    "man-chat/profile/" + randomUUID()
  );

  assert.equal(
    isEligibleForCleanup(job, tracking),
    false
  );
});

test("Legacy failed upload never reaches destroy", async () => {
  const { job, tracking } = makeAsset(
    "man-chat/media/" + randomUUID()
  );

  let destroyed = 0;

  const processor = createCleanupProcessor({
    allowDeletion: true,
    isConnected: () => true,
    claim: async () => job,
    getTracking: async () => tracking,
    protect: async () => ({
      matchedCount: 1,
    }),
    destroy: async () => {
      destroyed++;
      return { result: "ok" };
    },
  });

  const result = await processor.runOne();

  assert.equal(result.status, "protected");
  assert.equal(destroyed, 0);
});

test("Legacy deleted saved media protected", async () => {
  const service = createDeletedMediaService({
    findTracking: async () => {
      throw new Error("Must not reach tracking");
    },
  });

  const result = await service.inspect({
    _id: savedId,
    owner,
    deletedAt: new Date(),
    messageType: "image",
    attachment: {
      publicId: "man-chat/media/" + randomUUID(),
      resourceType: "image",
      fileSize: 1024,
    },
  });

  assert.equal(result.eligible, false);
  assert.equal(result.reason, "INVALID_ASSET");
});

test("Dedicated deleted saved image passes review", async () => {
  const publicId =
    createSavedMediaPublicId("image", "png");

  const service = createDeletedMediaService({
    findTracking: async () => ({
      owner,
      publicId,
      resourceType: "image",
      status: "committed",
      savedMessageId: savedId,
      fileSize: 1024,
      completedAt: new Date(),
      providerCompletedAt: new Date(),
    }),

    checkReferences: async () => ({
      checked: true,
      protected: false,
      references: [],
    }),
  });

  const result = await service.inspect({
    _id: savedId,
    owner,
    deletedAt: new Date(),
    messageType: "image",
    attachment: {
      publicId,
      resourceType: "image",
      fileSize: 1024,
    },
  });

  assert.equal(result.eligible, true);
  assert.equal(result.reason, "REVIEW_PASSED");
});
