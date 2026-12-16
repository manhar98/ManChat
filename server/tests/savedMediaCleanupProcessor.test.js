const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const {
  createCleanupProcessor,
  isEligibleForCleanup,
} = require(
  "../services/savedMediaCleanupProcessor"
);

const job = {
  _id: "test-job",
  owner: "507f1f77bcf86cd799439011",
  publicId: "man-chat/media/saved-v2/" + randomUUID(),
  resourceType: "image",
  lockToken: "test-lock",
};

const tracking = {
  owner: job.owner,
  publicId: job.publicId,
  resourceType: job.resourceType,
  status: "recovery_pending",
  savedMessageId: null,
  completedAt: null,
  providerCompletedAt: new Date(Date.now() - 60000),
  leaseUntil: new Date(Date.now() - 1000),
};

function makeProcessor(options = {}) {
  let deletes = 0;
  let completed = 0;
  let protectedJobs = 0;
  let retries = 0;

  const processor = createCleanupProcessor({
    allowDeletion: true,
    isConnected: () => true,
    claim: async () => job,

    getTracking: async () => tracking,

    checkReferences: async () => ({
      checked: true,
      protected: false,
      references: [],
    }),

    verifyLock: async () => true,

    acquireAssetLock: async () => ({
      _id: "507f1f77bcf86cd799439012",
      owner: job.owner,
      publicId: job.publicId,
      resourceType: job.resourceType,
      lockToken: "test-asset-lock",
    }),

    verifyAssetLock: async () => true,
    renewAssetLock: async () => true,
    releaseAssetLock: async () => true,
    ensureFence: async () => true,

    destroy: async (publicId, settings) => {
      assert.equal(publicId, job.publicId);
      assert.equal(settings.type, "authenticated");
      assert.equal(settings.resource_type, "image");
      assert.equal(settings.invalidate, true);

      deletes++;

      return { result: "ok" };
    },

    complete: async () => {
      completed++;
      return { matchedCount: 1 };
    },

    protect: async () => {
      protectedJobs++;
      return { matchedCount: 1 };
    },

    retry: async () => {
      retries++;
      return { matchedCount: 1 };
    },

    ...options,
  });

  return {
    processor,

    counts: () => ({
      deletes,
      completed,
      protectedJobs,
      retries,
    }),
  };
}

// TEST 1
test("Confirmed failed upload is eligible", () => {
  assert.equal(
    isEligibleForCleanup(job, tracking),
    true
  );
});

// TEST 2
test("Missing tracking blocks deletion", () => {
  assert.equal(
    isEligibleForCleanup(job, null),
    false
  );
});

// TEST 3
test("Committed upload is protected", () => {
  assert.equal(
    isEligibleForCleanup(job, {
      ...tracking,
      status: "committed",
    }),
    false
  );
});

// TEST 4
test("Unknown provider outcome protected", () => {
  assert.equal(
    isEligibleForCleanup(job, {
      ...tracking,
      providerCompletedAt: null,
    }),
    false
  );
});

// TEST 5
test("Active upload lease protected", () => {
  assert.equal(
    isEligibleForCleanup(job, {
      ...tracking,
      leaseUntil: new Date(Date.now() + 60000),
    }),
    false
  );
});

// TEST 6
test("Owner mismatch protected", () => {
  assert.equal(
    isEligibleForCleanup(job, {
      ...tracking,
      owner: "another-owner",
    }),
    false
  );
});

// TEST 7
test("Asset identity mismatch protected", () => {
  assert.equal(
    isEligibleForCleanup(job, {
      ...tracking,
      publicId: "man-chat/media/another",
    }),
    false
  );
});

// TEST 8
test("Existing saved message ID protected", () => {
  assert.equal(
    isEligibleForCleanup(job, {
      ...tracking,
      savedMessageId: "existing-message",
    }),
    false
  );
});

// TEST 9
test("Disabled processor does not claim jobs", async () => {
  const mock = makeProcessor({
    allowDeletion: false,

    claim: async () => {
      throw new Error("Must not claim");
    },
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "disabled");
  assert.equal(mock.counts().deletes, 0);
});

// TEST 10
test("Disconnected database skips processing", async () => {
  const mock = makeProcessor({
    isConnected: () => false,
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "skipped");
  assert.equal(mock.counts().deletes, 0);
});

// TEST 11
test("Empty queue succeeds safely", async () => {
  const mock = makeProcessor({
    claim: async () => null,
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "empty");
  assert.equal(mock.counts().deletes, 0);
});

// TEST 12
test("Chat reference blocks deletion", async () => {
  const mock = makeProcessor({
    checkReferences: async () => ({
      checked: true,
      protected: true,
      references: ["personal_chat"],
    }),
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "protected");
  assert.equal(mock.counts().deletes, 0);
});

// TEST 13
test("Reference database error schedules retry", async () => {
  const mock = makeProcessor({
    checkReferences: async () => ({
      checked: false,
      protected: true,
      references: [],
    }),
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "retry");
  assert.equal(mock.counts().deletes, 0);
});

// TEST 14
test("Lost job lock blocks deletion", async () => {
  const mock = makeProcessor({
    verifyLock: async () => false,
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "lock_lost");
  assert.equal(mock.counts().deletes, 0);
});

// TEST 15
test("Tracking change blocks deletion", async () => {
  let calls = 0;

  const mock = makeProcessor({
    getTracking: async () => {
      calls++;

      return calls === 1
        ? tracking
        : {
            ...tracking,
            status: "committed",
          };
    },
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "protected");
  assert.equal(mock.counts().deletes, 0);
});

// TEST 16
test("Eligible asset cleanup completes", async () => {
  const mock = makeProcessor();

  const result = await mock.processor.runOne();

  assert.equal(result.status, "completed");
  assert.equal(mock.counts().deletes, 1);
  assert.equal(mock.counts().completed, 1);
});

// TEST 17
test("Provider error schedules retry", async () => {
  const mock = makeProcessor({
    destroy: async () => {
      throw new Error("Provider unavailable");
    },
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "retry");
  assert.equal(mock.counts().retries, 1);
  assert.equal(mock.counts().completed, 0);
});

// TEST 18
test("Already missing asset completes safely", async () => {
  const mock = makeProcessor({
    destroy: async () => ({
      result: "not found",
    }),
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "completed");
  assert.equal(mock.counts().completed, 1);
});

// TEST 19
test("Unknown provider response cannot complete", async () => {
  const mock = makeProcessor({
    destroy: async () => ({
      result: "unknown",
    }),
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "retry");
  assert.equal(mock.counts().completed, 0);
});

// TEST 20
test("Expired lock cannot confirm completion", async () => {
  const mock = makeProcessor({
    complete: async () => ({
      matchedCount: 0,
    }),
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "lock_lost");
});

// TEST 21
test("Concurrent processing blocked", async () => {
  let release;

  const mock = makeProcessor({
    claim: () => new Promise(resolve => {
      release = resolve;
    }),
  });

  const first = mock.processor.runOne();

  const second = await mock.processor.runOne();

  assert.equal(second.status, "skipped");

  release(null);

  await first;
});

// TEST 22
test("Malformed reference response blocks deletion", async () => {
  const mock = makeProcessor({
    checkReferences: async () => ({
      checked: true,
      protected: false,
    }),
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "protected");
  assert.equal(mock.counts().deletes, 0);
});

// PERSISTENT FENCE INTEGRATION TESTS

test("Unavailable asset lock blocks deletion", async () => {
  const mock = makeProcessor({
    acquireAssetLock: async () => null,
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "retry");
  assert.equal(mock.counts().deletes, 0);
});

test("Wrong asset lock identity blocks deletion", async () => {
  const mock = makeProcessor({
    acquireAssetLock: async () => ({
      ...job,
      owner: "507f1f77bcf86cd799439099",
    }),
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "retry");
  assert.equal(mock.counts().deletes, 0);
});

test("Unconfirmed fence blocks provider deletion", async () => {
  const mock = makeProcessor({
    ensureFence: async () => false,
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "retry");
  assert.equal(mock.counts().deletes, 0);
});

test("Fence database failure blocks deletion", async () => {
  const mock = makeProcessor({
    ensureFence: async () => {
      throw new Error("Fence database unavailable");
    },
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "retry");
  assert.equal(mock.counts().deletes, 0);
});

test("Reference found after fencing blocks deletion", async () => {
  let calls = 0;

  const mock = makeProcessor({
    checkReferences: async () => {
      calls++;

      return {
        checked: true,
        protected: calls > 1,
        references: calls > 1
          ? ["personal_chat"]
          : [],
      };
    },
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "protected");
  assert.equal(mock.counts().deletes, 0);
});

test("Lost final reference check blocks deletion", async () => {
  let calls = 0;

  const mock = makeProcessor({
    checkReferences: async () => {
      calls++;

      return {
        checked: calls === 1,
        protected: calls > 1,
        references: [],
      };
    },
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "retry");
  assert.equal(mock.counts().deletes, 0);
});

test("Asset lock renewal failure blocks deletion", async () => {
  const mock = makeProcessor({
    renewAssetLock: async () => false,
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "retry");
  assert.equal(mock.counts().deletes, 0);
});

test("Lost asset lock before deletion blocks provider", async () => {
  let calls = 0;

  const mock = makeProcessor({
    verifyAssetLock: async () => {
      calls++;
      return calls === 1;
    },
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "retry");
  assert.equal(mock.counts().deletes, 0);
});

test("Lost asset lock after provider blocks completion", async () => {
  let calls = 0;

  const mock = makeProcessor({
    verifyAssetLock: async () => {
      calls++;
      return calls <= 2;
    },
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "retry");
  assert.equal(mock.counts().deletes, 1);
  assert.equal(mock.counts().completed, 0);
});

test("Confirmed provider result reaches finalizer", async () => {
  let providerResult;

  const mock = makeProcessor({
    destroy: async () => ({
      result: "not found",
    }),

    complete: async (currentJob, result) => {
      assert.equal(currentJob._id, job._id);
      providerResult = result;
      return { matchedCount: 1 };
    },
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "completed");
  assert.equal(providerResult, "not found");
});

test("Failed cleanup transaction schedules retry", async () => {
  const mock = makeProcessor({
    complete: async () => {
      throw new Error("Transaction failed");
    },
  });

  const result = await mock.processor.runOne();

  assert.equal(result.status, "retry");
  assert.equal(mock.counts().completed, 0);
});

test("Asset lock released when fencing fails", async () => {
  let releases = 0;

  const mock = makeProcessor({
    ensureFence: async () => false,

    releaseAssetLock: async lock => {
      assert.equal(lock.publicId, job.publicId);
      releases++;
      return true;
    },
  });

  await mock.processor.runOne();

  assert.equal(releases, 1);
  assert.equal(mock.counts().deletes, 0);
});
