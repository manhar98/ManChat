const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createSavedMediaPublicId,
} = require("../utils/savedMediaAssetIdentity");

const {
  buildFenceFilter,
  createDeletionFenceService,
} = require(
  "../services/savedMediaDeletionFenceService"
);

const {
  activeLeaseFilter,
} = require(
  "../services/savedUploadTrackingService"
);

const identity = {
  owner: "507f1f77bcf86cd799439011",
  publicId: createSavedMediaPublicId(
    "image",
    "png"
  ),
  resourceType: "image",
  kind: "failed_upload",
};

test("Valid failed upload fence accepted", () => {
  const filter = buildFenceFilter(identity);

  assert.equal(
    filter.publicId,
    identity.publicId
  );

  assert.equal(
    filter.status,
    "recovery_pending"
  );
});

test("Invalid owner rejected", () => {
  assert.throws(
    () => buildFenceFilter({
      ...identity,
      owner: "invalid",
    }),
    /Invalid fence owner/
  );
});

test("Legacy media rejected", () => {
  assert.throws(
    () => buildFenceFilter({
      ...identity,
      publicId: "man-chat/media/old-file",
    }),
    /Invalid dedicated fence asset/
  );
});

test("Unsupported fence kind rejected", () => {
  assert.throws(
    () => buildFenceFilter({
      ...identity,
      kind: "unknown",
    }),
    /Unsupported fence kind/
  );
});

test("Fence requires expired upload lease", () => {
  const filter = buildFenceFilter(identity);

  assert.ok(filter.leaseUntil.$lte);
});

test("Fence requires provider confirmation", () => {
  const filter = buildFenceFilter(identity);

  assert.equal(
    filter.providerCompletedAt.$type,
    "date"
  );

  assert.ok(
    filter.providerCompletedAt.$lte
  );
});

test("Committed upload cannot be fenced by failed path", () => {
  const filter = buildFenceFilter(identity);

  assert.equal(
    filter.savedMessageId,
    null
  );

  assert.equal(
    filter.completedAt,
    null
  );

  assert.equal(
    filter.status,
    "recovery_pending"
  );
});

test("Completed cleanup excluded", () => {
  const filter = buildFenceFilter(identity);

  assert.equal(
    filter.cleanupCompletedAt,
    null
  );
});

test("Existing fence cannot be overwritten", () => {
  const filter = buildFenceFilter(identity);

  assert.equal(
    filter.deletionFencedAt,
    null
  );
});

test("Fence uses atomic database update", async () => {
  const service = createDeletionFenceService({
    Model: {
      async updateOne(filter, update) {
        assert.equal(
          filter.owner,
          identity.owner
        );

        assert.equal(
          filter.deletionFencedAt,
          null
        );

        assert.ok(
          update.$set.deletionFencedAt instanceof Date
        );

        return {
          matchedCount: 1,
        };
      },
    },
  });

  assert.equal(
    await service.fenceFailedUpload(identity),
    true
  );
});

test("Unavailable asset cannot be fenced", async () => {
  const service = createDeletionFenceService({
    Model: {
      async updateOne() {
        return {
          matchedCount: 0,
        };
      },
    },
  });

  assert.equal(
    await service.fenceFailedUpload(identity),
    false
  );
});

test("Database failure blocks fencing", async () => {
  const service = createDeletionFenceService({
    Model: {
      async updateOne() {
        throw new Error(
          "Database unavailable"
        );
      },
    },
  });

  await assert.rejects(
    () => service.fenceFailedUpload(identity),
    /Database unavailable/
  );
});

test("Upload lease rejects fenced assets", () => {
  const filter = activeLeaseFilter(
    "507f1f77bcf86cd799439012",
    "test-token"
  );

  assert.equal(
    filter.deletionFencedAt,
    null
  );
});

test("Upload lease rejects completed cleanup", () => {
  const filter = activeLeaseFilter(
    "507f1f77bcf86cd799439012",
    "test-token"
  );

  assert.equal(
    filter.cleanupCompletedAt,
    null
  );
});
