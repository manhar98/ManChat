const test = require("node:test");
const assert = require("node:assert/strict");

const mongoose = require("mongoose");

const SavedMediaCleanup = require(
  "../models/SavedMediaCleanup"
);

const {
  MAX_ATTEMPTS,
  validateAsset,
  calculateRetryDelay,
} = require(
  "../services/savedMediaCleanupQueue"
);

const owner = new mongoose.Types.ObjectId();

const validAsset = {
  publicId: "man-chat/media/test-file",
  resourceType: "raw",
  owner,
  reason: "database_save_failed",
};

// TEST 1
test("Valid cleanup asset accepted", () => {
  assert.equal(
    validateAsset(validAsset),
    true
  );
});

// TEST 2
test("External asset rejected", () => {
  assert.throws(() =>
    validateAsset({
      ...validAsset,
      publicId: "another-folder/private-file",
    })
  );
});

// TEST 3
test("Invalid resource type rejected", () => {
  assert.throws(() =>
    validateAsset({
      ...validAsset,
      resourceType: "unknown",
    })
  );
});

// TEST 4
test("Invalid owner rejected", () => {
  assert.throws(() =>
    validateAsset({
      ...validAsset,
      owner: "invalid-user",
    })
  );
});

// TEST 5
test("Invalid cleanup reason rejected", () => {
  assert.throws(() =>
    validateAsset({
      ...validAsset,
      reason: "unknown",
    })
  );
});

// TEST 6
test("Suspicious public ID rejected", () => {
  assert.throws(() =>
    validateAsset({
      ...validAsset,
      publicId: "man-chat/media/../profile",
    })
  );
});

// TEST 7
test("Retry delay increases", () => {
  assert.equal(
    calculateRetryDelay(1),
    5 * 60 * 1000
  );

  assert.equal(
    calculateRetryDelay(2),
    10 * 60 * 1000
  );

  assert.equal(
    calculateRetryDelay(3),
    20 * 60 * 1000
  );
});

// TEST 8
test("Retry delay limited to six hours", () => {
  assert.equal(
    calculateRetryDelay(100),
    6 * 60 * 60 * 1000
  );
});

// TEST 9
test("Maximum cleanup attempts is ten", () => {
  assert.equal(MAX_ATTEMPTS, 10);
});

// TEST 10
test("Cleanup model default values", async () => {
  const job = new SavedMediaCleanup(
    validAsset
  );

  assert.equal(job.status, "pending");
  assert.equal(job.attempts, 0);
  assert.equal(job.lockedUntil, null);
  assert.equal(job.completedAt, null);
  await job.validate();
});

// TEST 11
test("Invalid model status rejected", async () => {
  const job = new SavedMediaCleanup({
    ...validAsset,
    status: "invalid",
  });

  await assert.rejects(() => job.validate(), { name: "ValidationError" });
});

// TEST 12
test("Unique cleanup asset index configured", () => {
  const indexes =
    SavedMediaCleanup.schema.indexes();

  const uniqueIndex = indexes.find(
    ([fields, options]) =>
      fields.publicId === 1 &&
      fields.resourceType === 1 &&
      options.unique === true
  );

  assert.ok(uniqueIndex);
});