const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createDeletionFenceService,
} = require("../services/savedMediaDeletionFenceService");

const timestamp = new Date("2026-01-01T12:00:00Z");

const identity = {
  owner: "507f1f77bcf86cd799439011",
  publicId:
    "man-chat/media/saved-v2/550e8400-e29b-41d4-a716-446655440000",
  resourceType: "image",
};

function createFixture({
  matchedCount = 1,
  persisted = true,
  updateError = false,
  readError = false,
} = {}) {
  const calls = [];

  const Model = {
    async updateOne(filter, update, options) {
      calls.push({
        type: "update",
        filter,
        update,
        options,
      });

      if (updateError) {
        throw new Error("Database update failed");
      }

      return { matchedCount };
    },

    exists(filter) {
      calls.push({
        type: "exists",
        filter,
      });

      return {
        read(mode) {
          calls.push({ type: "read", mode });
          return this;
        },

        async readConcern(level) {
          calls.push({
            type: "readConcern",
            level,
          });

          if (readError) {
            throw new Error("Database read failed");
          }

          return persisted
            ? { _id: identity.owner }
            : null;
        },
      };
    },
  };

  const service = createDeletionFenceService({
    Model,
    now: () => timestamp,
  });

  return { service, calls };
}

test("New permanent fence confirmed", async () => {
  const { service } = createFixture();

  assert.equal(
    await service.ensureFailedUploadFence(identity),
    true
  );
});

test("Existing valid fence supports retry", async () => {
  const { service } = createFixture({
    matchedCount: 0,
    persisted: true,
  });

  assert.equal(
    await service.ensureFailedUploadFence(identity),
    true
  );
});

test("Missing fence blocks cleanup", async () => {
  const { service } = createFixture({
    matchedCount: 0,
    persisted: false,
  });

  assert.equal(
    await service.ensureFailedUploadFence(identity),
    false
  );
});

test("New fence must be confirmed by database", async () => {
  const { service } = createFixture({
    matchedCount: 1,
    persisted: false,
  });

  assert.equal(
    await service.ensureFailedUploadFence(identity),
    false
  );
});

test("Fence uses majority write concern", async () => {
  const { service, calls } = createFixture();

  await service.ensureFailedUploadFence(identity);

  assert.equal(
    calls[0].options.writeConcern.w,
    "majority"
  );
});

test("Fence verification uses primary database", async () => {
  const { service, calls } = createFixture();

  await service.ensureFailedUploadFence(identity);

  assert.ok(
    calls.some(
      call =>
        call.type === "read" &&
        call.mode === "primary"
    )
  );

  assert.ok(
    calls.some(
      call =>
        call.type === "readConcern" &&
        call.level === "majority"
    )
  );
});

test("Retry cannot overwrite original fence", async () => {
  const { service, calls } = createFixture({
    matchedCount: 0,
  });

  await service.ensureFailedUploadFence(identity);

  assert.equal(
    calls[0].filter.deletionFencedAt,
    null
  );
});

test("Completed cleanup remains excluded", async () => {
  const { service, calls } = createFixture();

  await service.ensureFailedUploadFence(identity);

  assert.equal(
    calls[1].filter.cleanupCompletedAt,
    null
  );
});

test("Committed uploads remain protected", async () => {
  const { service, calls } = createFixture();

  await service.ensureFailedUploadFence(identity);

  assert.equal(
    calls[1].filter.status,
    "recovery_pending"
  );

  assert.equal(
    calls[1].filter.savedMessageId,
    null
  );

  assert.equal(
    calls[1].filter.completedAt,
    null
  );
});

test("Active upload lease remains protected", async () => {
  const { service, calls } = createFixture();

  await service.ensureFailedUploadFence(identity);

  assert.deepEqual(
    calls[1].filter.leaseUntil,
    { $lte: timestamp }
  );
});

test("Provider completion remains mandatory", async () => {
  const { service, calls } = createFixture();

  await service.ensureFailedUploadFence(identity);

  assert.deepEqual(
    calls[1].filter.providerCompletedAt,
    {
      $type: "date",
      $lte: timestamp,
    }
  );
});

test("Database update failure blocks fencing", async () => {
  const { service } = createFixture({
    updateError: true,
  });

  await assert.rejects(
    () => service.ensureFailedUploadFence(identity),
    /Database update failed/
  );
});

test("Database read failure blocks fencing", async () => {
  const { service } = createFixture({
    readError: true,
  });

  await assert.rejects(
    () => service.ensureFailedUploadFence(identity),
    /Database read failed/
  );
});

test("Legacy media cannot receive retry fence", async () => {
  const { service, calls } = createFixture();

  await assert.rejects(
    () =>
      service.ensureFailedUploadFence({
        ...identity,
        publicId: "man-chat/media/legacy-image",
      }),
    /Invalid dedicated fence asset/
  );

  assert.equal(calls.length, 0);
});

test("Wrong owner identity rejected", async () => {
  const { service, calls } = createFixture();

  await assert.rejects(
    () =>
      service.ensureFailedUploadFence({
        ...identity,
        owner: "invalid",
      }),
    /Invalid fence owner/
  );

  assert.equal(calls.length, 0);
});
