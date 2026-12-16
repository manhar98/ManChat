const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const {
  hasMatchingTracking,
  createDeletedMediaService,
} = require("../services/savedDeletedMediaService");

const {
  createDeletedCleanupWorker,
} = require("../services/savedMessageCleanupService");

const item = {
  _id: "507f1f77bcf86cd799439011",
  owner: "507f1f77bcf86cd799439012",
  deletedAt: new Date(),
  messageType: "image",
  attachment: {
    publicId: "man-chat/media/saved-v2/" + randomUUID(),
    resourceType: "image",
    fileSize: 1024,
  },
};

const tracking = {
  owner: item.owner,
  savedMessageId: item._id,
  publicId: item.attachment.publicId,
  resourceType: "image",
  fileSize: 1024,
  status: "committed",
  completedAt: new Date(),
  providerCompletedAt: new Date(),
};

const noReferences = async () => ({
  checked: true,
  protected: false,
  references: [],
});

function makeService(options = {}) {
  return createDeletedMediaService({
    findTracking: async () => tracking,
    checkReferences: noReferences,
    ...options,
  });
}

test("Matching committed tracking accepted", () => {
  assert.equal(
    hasMatchingTracking(item, tracking),
    true
  );
});

test("Owner mismatch rejected", () => {
  assert.equal(
    hasMatchingTracking(item, {
      ...tracking,
      owner: "another-owner",
    }),
    false
  );
});

test("Active saved item protected", async () => {
  const result = await makeService().inspect({
    ...item,
    deletedAt: null,
  });

  assert.equal(result.eligible, false);
});

test("Missing tracking blocks media cleanup", async () => {
  const service = makeService({
    findTracking: async () => null,
  });

  const result = await service.inspect(item);

  assert.equal(result.eligible, false);
  assert.equal(
    result.reason,
    "TRACKING_NOT_CONFIRMED"
  );
});

test("Unconfirmed provider blocks cleanup", async () => {
  const service = makeService({
    findTracking: async () => ({
      ...tracking,
      providerCompletedAt: null,
    }),
  });

  assert.equal(
    (await service.inspect(item)).eligible,
    false
  );
});

test("Referenced media protected", async () => {
  const service = makeService({
    checkReferences: async () => ({
      checked: true,
      protected: true,
      references: ["group_chat"],
    }),
  });

  assert.equal(
    (await service.inspect(item)).eligible,
    false
  );
});

test("Reference error blocks cleanup", async () => {
  const service = makeService({
    checkReferences: async () => {
      throw new Error("Database unavailable");
    },
  });

  assert.equal(
    (await service.inspect(item)).eligible,
    false
  );
});

test("Eligible media passes review", async () => {
  const result = await makeService().inspect(item);

  assert.equal(result.eligible, true);
  assert.equal(result.reason, "REVIEW_PASSED");
});

test("Deleted text note eligible", async () => {
  const result = await makeService().inspect({
    ...item,
    messageType: "text",
    attachment: null,
  });

  assert.equal(result.reason, "TEXT_NOTE");
});

test("Worker skips disconnected database", async () => {
  const worker = createDeletedCleanupWorker({
    isConnected: () => false,
  });

  assert.equal(
    (await worker.run()).skipped,
    true
  );
});

test("Worker retains eligible media", async () => {
  let deferred = 0;

  const worker = createDeletedCleanupWorker({
    isConnected: () => true,
    findItems: async () => [item],
    inspect: async () => ({
      eligible: true,
      reason: "REVIEW_PASSED",
    }),
    removeNote: async () => {
      throw new Error("Media must not be removed");
    },
    defer: async () => {
      deferred++;
    },
  });

  const result = await worker.run();

  assert.equal(result.cleaned, 0);
  assert.equal(result.reviewPassed, 1);
  assert.equal(deferred, 1);
});

test("Worker removes deleted text note", async () => {
  const note = {
    ...item,
    attachment: null,
    messageType: "text",
  };

  const worker = createDeletedCleanupWorker({
    isConnected: () => true,
    findItems: async () => [note],
    inspect: async () => ({
      eligible: true,
      reason: "TEXT_NOTE",
    }),
    removeNote: async () => ({
      deletedCount: 1,
    }),
  });

  const result = await worker.run();

  assert.equal(result.cleaned, 1);
});

test("Worker duplicate startup blocked", () => {
  const worker = createDeletedCleanupWorker();

  try {
    assert.equal(worker.start(), true);
    assert.equal(worker.start(), false);
  } finally {
    worker.stop();
  }
});

test("Worker shutdown is safe", () => {
  const worker = createDeletedCleanupWorker();

  worker.start();

  assert.equal(worker.stop(), true);
  assert.equal(worker.stop(), false);
});
