const test = require("node:test");

const assert = require("node:assert/strict");

const mongoose = require("mongoose");

const SavedUploadTracking = require(
  "../models/SavedUploadTracking"
);

const {
  LEASE_DURATION,
  MAX_FILE_SIZE,
  ACTIVE_STATUSES,
  validId,
  validateTrackingData,
  activeLeaseFilter,
  markUploadCommitted,
  findExpiredUploads,
} = require(
  "../services/savedUploadTrackingService"
);

const owner = new mongoose.Types.ObjectId();

const validData = {
  owner,
  publicId: "man-chat/media/test-upload.pdf",
  resourceType: "raw",
  fileSize: 1024,
};

// TEST 1
test("Valid upload accepted", () => {
  assert.equal(
    validateTrackingData(validData),
    true
  );
});

// TEST 2
test("Invalid owner rejected", () => {
  assert.throws(() =>
    validateTrackingData({
      ...validData,
      owner: "invalid",
    })
  );
});

// TEST 3
test("External public ID rejected", () => {
  assert.throws(() =>
    validateTrackingData({
      ...validData,
      publicId: "external/test.pdf",
    })
  );
});

// TEST 4
test("Suspicious public ID rejected", () => {
  assert.throws(() =>
    validateTrackingData({
      ...validData,
      publicId: "man-chat/media/../profile",
    })
  );
});

// TEST 5
test("Invalid resource type rejected", () => {
  assert.throws(() =>
    validateTrackingData({
      ...validData,
      resourceType: "unknown",
    })
  );
});

// TEST 6
test("Empty file rejected", () => {
  assert.throws(() =>
    validateTrackingData({
      ...validData,
      fileSize: 0,
    })
  );
});

// TEST 7
test("File larger than 10 MB rejected", () => {
  assert.throws(() =>
    validateTrackingData({
      ...validData,
      fileSize: MAX_FILE_SIZE + 1,
    })
  );
});

// TEST 8
test("Maximum file size accepted", () => {
  assert.equal(
    validateTrackingData({
      ...validData,
      fileSize: MAX_FILE_SIZE,
    }),
    true
  );
});

// TEST 9
test("Fractional file size rejected", () => {
  assert.throws(() =>
    validateTrackingData({
      ...validData,
      fileSize: 100.5,
    })
  );
});

// TEST 10
test("Valid MongoDB ID accepted", () => {
  assert.equal(validId(owner), true);
  assert.equal(validId("invalid"), false);
});

// TEST 11
test("Upload lease duration is 15 minutes", () => {
  assert.equal(
    LEASE_DURATION,
    15 * 60 * 1000
  );
});

// TEST 12
test("Committed uploads excluded from active states", () => {
  assert.equal(
    ACTIVE_STATUSES.includes("committed"),
    false
  );

  assert.equal(
    ACTIVE_STATUSES.includes("recovery_pending"),
    false
  );
});

// TEST 13
test("Lease filter requires valid tracking ID", () => {
  assert.throws(() =>
    activeLeaseFilter("invalid", "test-token")
  );
});

// TEST 14
test("Empty lease token rejected", () => {
  assert.throws(() =>
    activeLeaseFilter(owner, "")
  );
});

// TEST 15
test("Lease filter protects expired uploads", () => {
  const filter = activeLeaseFilter(
    owner,
    "test-token"
  );

  assert.ok(
    filter.leaseUntil.$gt instanceof Date
  );

  assert.equal(
    filter.leaseToken,
    "test-token"
  );
});

// TEST 16
test("Tracking model defaults are correct", async () => {
  const tracking = new SavedUploadTracking({
    ...validData,

    leaseToken: "test-token",

    leaseUntil: new Date(
      Date.now() + LEASE_DURATION
    ),
  });

  await tracking.validate();

  assert.equal(tracking.status, "prepared");
  assert.equal(tracking.completedAt, null);
  assert.equal(tracking.savedMessageId, null);
});

// TEST 17
test("Invalid tracking status rejected", async () => {
  const tracking = new SavedUploadTracking({
    ...validData,

    status: "invalid",

    leaseToken: "test-token",

    leaseUntil: new Date(
      Date.now() + LEASE_DURATION
    ),
  });

  await assert.rejects(
    () => tracking.validate(),
    { name: "ValidationError" }
  );
});

// TEST 18
test("Commit without transaction rejected", async () => {
  await assert.rejects(
    () => markUploadCommitted(
      owner,
      "test-token",
      owner
    ),
    /transaction required/
  );
});

// TEST 19
test("Invalid recovery batch size rejected", async () => {
  await assert.rejects(
    () => findExpiredUploads(101)
  );
});

// TEST 20
test("Unique asset tracking index configured", () => {
  const indexes =
    SavedUploadTracking.schema.indexes();

  const uniqueIndex = indexes.find(
    ([fields, options]) =>
      fields.publicId === 1 &&
      fields.resourceType === 1 &&
      options.unique === true
  );

  assert.ok(uniqueIndex);
});