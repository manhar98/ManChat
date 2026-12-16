const test = require("node:test");
const assert = require("node:assert/strict");

const {
  LOCK_DURATION,
  validateIdentity,
  createDeletionLockService,
} = require(
  "../services/savedMediaDeletionLockService"
);

const {
  createSavedMediaPublicId,
} = require("../utils/savedMediaAssetIdentity");

const identity = {
  owner: "507f1f77bcf86cd799439011",
  publicId: createSavedMediaPublicId("image", "png"),
  resourceType: "image",
};

const lock = {
  ...identity,
  _id: "507f1f77bcf86cd799439012",
  lockToken: "test-token",
};

test("Lock duration is five minutes", () => {
  assert.equal(LOCK_DURATION, 300000);
});

test("Dedicated identity accepted", () => {
  assert.equal(validateIdentity(identity), true);
});

test("Invalid owner rejected", () => {
  assert.throws(() =>
    validateIdentity({
      ...identity,
      owner: "invalid",
    })
  );
});

test("Legacy asset rejected", () => {
  assert.throws(() =>
    validateIdentity({
      ...identity,
      publicId: "man-chat/media/old-file",
    })
  );
});

test("Invalid resource type rejected", () => {
  assert.throws(() =>
    validateIdentity({
      ...identity,
      resourceType: "unknown",
    })
  );
});

test("Lock acquisition uses atomic update", async () => {
  const service = createDeletionLockService({
    generateToken: () => "test-token",

    Model: {
      async findOneAndUpdate(filter, update, options) {

        assert.equal(
          filter.publicId,
          identity.publicId
        );

        assert.ok(filter.lockedUntil.$lte);

        assert.equal(
          update.$set.lockToken,
          "test-token"
        );

        assert.equal(options.upsert, true);

        return lock;
      },
    },
  });

  assert.equal(
    (await service.acquire(identity)).lockToken,
    "test-token"
  );
});

test("Duplicate lock acquisition safely rejected", async () => {
  const service = createDeletionLockService({
    Model: {
      async findOneAndUpdate() {
        const error = new Error("Duplicate key");

        error.code = 11000;

        throw error;
      },
    },
  });

  assert.equal(
    await service.acquire(identity),
    null
  );
});

test("Database error is not ignored", async () => {
  const service = createDeletionLockService({
    Model: {
      async findOneAndUpdate() {
        throw new Error("Database unavailable");
      },
    },
  });

  await assert.rejects(
    () => service.acquire(identity),
    /Database unavailable/
  );
});

test("Verification checks token and expiry", async () => {
  const service = createDeletionLockService({
    Model: {
      async exists(filter) {

        assert.equal(
          filter.lockToken,
          lock.lockToken
        );

        assert.equal(filter.owner, lock.owner);

        assert.ok(filter.lockedUntil.$gt);

        return { _id: lock._id };
      },
    },
  });

  assert.equal(await service.verify(lock), true);
});

test("Lost lock verification fails", async () => {
  const service = createDeletionLockService({
    Model: {
      async exists() {
        return null;
      },
    },
  });

  assert.equal(await service.verify(lock), false);
});

test("Valid lock renewal succeeds", async () => {
  const service = createDeletionLockService({
    Model: {
      async updateOne(filter, update) {

        assert.equal(
          filter.lockToken,
          lock.lockToken
        );

        assert.ok(filter.lockedUntil.$gt);

        assert.ok(update.$set.lockedUntil);

        return { matchedCount: 1 };
      },
    },
  });

  assert.equal(await service.renew(lock), true);
});

test("Expired or replaced lock cannot renew", async () => {
  const service = createDeletionLockService({
    Model: {
      async updateOne() {
        return { matchedCount: 0 };
      },
    },
  });

  assert.equal(await service.renew(lock), false);
});

test("Lock release checks ownership token", async () => {
  const service = createDeletionLockService({
    Model: {
      async deleteOne(filter) {

        assert.equal(
          filter.lockToken,
          lock.lockToken
        );

        assert.equal(filter.owner, lock.owner);

        return { deletedCount: 1 };
      },
    },
  });

  assert.equal(await service.release(lock), true);
});

test("Stale worker cannot release replacement lock", async () => {
  const service = createDeletionLockService({
    Model: {
      async deleteOne() {
        return { deletedCount: 0 };
      },
    },
  });

  assert.equal(await service.release(lock), false);
});

test("Missing lock token rejected", async () => {
  const service = createDeletionLockService();

  await assert.rejects(
    () => service.verify({
      ...lock,
      lockToken: null,
    }),
    /Invalid deletion lock/
  );
});
