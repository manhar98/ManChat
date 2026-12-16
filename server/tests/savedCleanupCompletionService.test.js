const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createSavedMediaPublicId,
} = require("../utils/savedMediaAssetIdentity");

const {
  validateCleanupIdentity,
  finalizeFailedUploadCleanup,
  finalizeDeletedSavedMedia,
} = require("../services/savedCleanupCompletionService");

const {
  isEligibleForCleanup,
} = require("../services/savedMediaCleanupProcessor");

const {
  hasMatchingTracking,
} = require("../services/savedDeletedMediaService");

const owner = "507f1f77bcf86cd799439011";
const savedId = "507f1f77bcf86cd799439012";

const publicId =
  createSavedMediaPublicId("image", "png");

const identity = {
  owner,
  publicId,
  resourceType: "image",
  providerResult: "ok",
};

test("Confirmed cleanup identity accepted", () => {
  assert.equal(
    validateCleanupIdentity(identity),
    true
  );
});

test("Not found provider response accepted", () => {
  assert.equal(
    validateCleanupIdentity({
      ...identity,
      providerResult: "not found",
    }),
    true
  );
});

test("Unknown provider result rejected", () => {
  assert.throws(() =>
    validateCleanupIdentity({
      ...identity,
      providerResult: "unknown",
    })
  );
});

test("Invalid owner rejected", () => {
  assert.throws(() =>
    validateCleanupIdentity({
      ...identity,
      owner: "invalid",
    })
  );
});

test("Legacy asset rejected", () => {
  assert.throws(() =>
    validateCleanupIdentity({
      ...identity,
      publicId: "man-chat/media/legacy",
    })
  );
});

test("Invalid resource type rejected", () => {
  assert.throws(() =>
    validateCleanupIdentity({
      ...identity,
      resourceType: "unknown",
    })
  );
});

test("Previously cleaned failed upload protected", () => {
  const job = {
    owner,
    publicId,
    resourceType: "image",
  };

  const tracking = {
    ...job,
    status: "recovery_pending",
    providerCompletedAt:
      new Date(Date.now() - 60000),
    leaseUntil:
      new Date(Date.now() - 1000),
    completedAt: null,
    savedMessageId: null,
    cleanupCompletedAt: new Date(),
  };

  assert.equal(
    isEligibleForCleanup(job, tracking),
    false
  );
});

test("Previously cleaned committed file protected", () => {
  const item = {
    _id: savedId,
    owner,
    deletedAt: new Date(),
    attachment: {
      publicId,
      resourceType: "image",
      fileSize: 1024,
    },
  };

  const tracking = {
    owner,
    publicId,
    resourceType: "image",
    fileSize: 1024,
    savedMessageId: savedId,
    status: "committed",
    completedAt: new Date(),
    providerCompletedAt: new Date(),
    cleanupCompletedAt: new Date(),
  };

  assert.equal(
    hasMatchingTracking(item, tracking),
    false
  );
});

test("Finalizer requires a valid cleanup job", async () => {
  await assert.rejects(
    () => finalizeFailedUploadCleanup(
      {
        ...identity,
        _id: "invalid",
        lockToken: "test",
      },
      "ok"
    ),
    /Invalid cleanup job/
  );
});

test("Deleted media finalizer requires transaction", async () => {
  await assert.rejects(
    () => finalizeDeletedSavedMedia(
      {},
      "ok",
      null
    ),
    /Active cleanup transaction required/
  );
});

test("Failed finalizer requires asset lock", async () => {
  await assert.rejects(
    () => finalizeFailedUploadCleanup(
      {
        ...identity,
        _id: savedId,
        lockToken: "queue-token",
      },
      "ok"
    ),
    /Invalid cleanup asset lock/
  );
});

test("Failed finalizer rejects foreign asset lock", async () => {
  await assert.rejects(
    () => finalizeFailedUploadCleanup(
      {
        ...identity,
        _id: savedId,
        lockToken: "queue-token",
      },
      "ok",
      {
        ...identity,
        _id: savedId,
        owner: "507f1f77bcf86cd799439099",
        lockToken: "asset-token",
      }
    ),
    /Invalid cleanup asset lock/
  );
});
