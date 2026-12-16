const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createRecoveryWorker,
  RECOVERY_INTERVAL,
  BATCH_SIZE,
} = require("../services/savedUploadRecoveryWorker");

function makeWorker(options = {}) {
  return createRecoveryWorker({
    isConnected: () => true,
    findExpired: async () => [],
    markPending: async () => null,
    ...options,
  });
}

// TEST 1
test("Recovery interval is five minutes", () => {
  assert.equal(
    RECOVERY_INTERVAL,
    5 * 60 * 1000
  );
});

// TEST 2
test("Recovery batch size is twenty", () => {
  assert.equal(BATCH_SIZE, 20);
});

// TEST 3
test("Disconnected database skips recovery", async () => {
  const worker = makeWorker({
    isConnected: () => false,

    findExpired: async () => {
      throw new Error("Should not execute");
    },
  });

  assert.equal(
    (await worker.run()).skipped,
    true
  );
});

// TEST 4
test("Empty recovery batch succeeds", async () => {
  const worker = makeWorker();

  const result = await worker.run();

  assert.equal(result.checked, 0);
  assert.equal(result.failed, 0);
});

// TEST 5
test("Expired upload marked recovery pending", async () => {
  const worker = makeWorker({
    findExpired: async () => [
      { _id: "test-upload" }
    ],

    markPending: async id => {
      assert.equal(id, "test-upload");

      return {
        status: "recovery_pending",
      };
    },
  });

  const result = await worker.run();

  assert.equal(result.checked, 1);
  assert.equal(result.recovered, 1);
});

// TEST 6
test("Already committed upload is skipped", async () => {
  const worker = makeWorker({
    findExpired: async () => [
      { _id: "test-upload" }
    ],

    markPending: async () => null,
  });

  const result = await worker.run();

  assert.equal(result.skipped, 1);
  assert.equal(result.recovered, 0);
});

// TEST 7
test("Database update failure does not crash worker", async () => {
  const worker = makeWorker({
    findExpired: async () => [
      { _id: "test-upload" }
    ],

    markPending: async () => {
      throw new Error("Database error");
    },
  });

  const result = await worker.run();

  assert.equal(result.failed, 1);
  assert.equal(result.recovered, 0);
});

// TEST 8
test("Concurrent worker execution blocked", async () => {
  let release;

  const worker = makeWorker({
    findExpired: () =>
      new Promise(resolve => {
        release = resolve;
      }),
  });

  const firstRun = worker.run();

  const secondRun = await worker.run();

  assert.equal(secondRun.skipped, true);

  release([]);

  await firstRun;
});

// TEST 9
test("Duplicate timer startup blocked", () => {
  const worker = makeWorker();

  try {
    assert.equal(worker.start(), true);
    assert.equal(worker.start(), false);
  } finally {
    worker.stop();
  }
});

// TEST 10
test("Worker shutdown is safe", () => {
  const worker = makeWorker();

  try {
    assert.equal(worker.start(), true);
    assert.equal(worker.stop(), true);
    assert.equal(worker.stop(), false);
  } finally {
    worker.stop();
  }
});

// TEST 11
test("Worker can recover after query failure", async () => {
  let calls = 0;

  const worker = makeWorker({
    findExpired: async () => {
      calls++;

      if (calls === 1) {
        throw new Error("Temporary error");
      }

      return [];
    },
  });

  await assert.rejects(
    () => worker.run(),
    /Temporary error/
  );

  const result = await worker.run();

  assert.equal(result.checked, 0);
});

// TEST 12
test("Recovery continues after individual failure", async () => {
  const worker = makeWorker({
    findExpired: async () => [
      { _id: "first" },
      { _id: "second" },
    ],

    markPending: async id => {
      if (id === "first") {
        throw new Error("Temporary error");
      }

      return {
        status: "recovery_pending",
      };
    },
  });

  const result = await worker.run();

  assert.equal(result.checked, 2);
  assert.equal(result.failed, 1);
  assert.equal(result.recovered, 1);
});
