const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");
const fs = require("node:fs");
const path = require("node:path");

require("dotenv").config({ quiet: true });

const Tracking = require("../models/SavedUploadTracking");
const Queue = require("../models/SavedMediaCleanup");
const Lock = require("../models/SavedMediaDeletionLock");
const Message = require("../models/Message");

const {
  createCleanupProcessor,
} = require("../services/savedMediaCleanupProcessor");

const {
  enqueueSavedMediaCleanup,
} = require("../services/savedMediaCleanupQueue");

const {
  ensureFailedUploadFence,
} = require("../services/savedMediaDeletionFenceService");

const servicesDirectory = path.join(
  __dirname,
  "../services"
);

const lockFiles = fs.readdirSync(servicesDirectory)
  .filter(name => /DeletionLock.*\.js$/.test(name));

assert.equal(lockFiles.length, 1);

const {
  acquireDeletionLock,
  releaseDeletionLock,
} = require(
  path.join(servicesDirectory, lockFiles[0])
);

async function createFixture() {
  const owner = new mongoose.Types.ObjectId();

  const identity = {
    owner,
    publicId: "man-chat/media/saved-v2/" + randomUUID(),
    resourceType: "image",
  };

  const tracking = await Tracking.create({
    ...identity,

    status: "recovery_pending",

    fileSize: 1024,

    leaseToken: randomUUID(),

    leaseUntil: new Date(Date.now() - 60000),

    providerCompletedAt: new Date(
      Date.now() - 120000
    ),
  });

  const job = await enqueueSavedMediaCleanup({
    ...identity,
    reason: "upload_failed",
  });

  await Queue.updateOne(
    { _id: job._id },
    {
      $set: {
        nextRetryAt: new Date(Date.now() - 1000),
      },
    }
  );

  return {
    identity,
    tracking,
    job,
  };
}

function makeProcessor(options = {}) {
  return createCleanupProcessor({
    allowDeletion: true,

    // Never call the real Cloudinary API in this test.

    destroy: async () => ({
      result: "ok",
    }),

    ...options,
  });
}

async function getState(fixture) {
  return {
    tracking: await Tracking.findById(
      fixture.tracking._id
    ).lean(),

    job: await Queue.findById(
      fixture.job._id
    ).lean(),
  };
}

test(
  "Real fenced cleanup processor integration",
  { timeout: 120000 },

  async t => {

    assert.ok(process.env.MONGO_URI);

    const dbName =
      "mc_fence_test_" +
      randomUUID().replace(/-/g, "").slice(0, 16);

    try {
      await mongoose.connect(
        process.env.MONGO_URI,
        {
          dbName,
          serverSelectionTimeoutMS: 15000,
        }
      );

      assert.equal(
        mongoose.connection.name,
        dbName
      );

      await Tracking.init();
      await Queue.init();
      await Lock.init();

      console.log("ISOLATED DATABASE: READY");
      console.log("CLOUDINARY DELETION: MOCK ONLY");

      // TEST 1

      await t.test(
        "Disabled processor cannot claim job",
        async () => {
          const fixture = await createFixture();

          let deletes = 0;

          const processor = makeProcessor({
            allowDeletion: false,

            destroy: async () => {
              deletes++;
              return { result: "ok" };
            },
          });

          const result = await processor.runOne();

          const state = await getState(fixture);

          assert.equal(result.status, "disabled");
          assert.equal(deletes, 0);
          assert.equal(state.job.status, "pending");
          assert.equal(
            state.tracking.deletionFencedAt,
            null
          );

          await Queue.deleteOne({
            _id: fixture.job._id,
          });
        }
      );

      // TEST 2

      await t.test(
        "Real fence and lock precede cleanup completion",
        async () => {
          const fixture = await createFixture();

          let deletes = 0;

          const processor = makeProcessor({
            destroy: async publicId => {
              assert.equal(
                publicId,
                fixture.identity.publicId
              );

              const state = await getState(fixture);

              assert.ok(
                state.tracking.deletionFencedAt
              );

              const lock = await Lock.findOne({
                publicId,
                resourceType: "image",
                lockedUntil: {
                  $gt: new Date(),
                },
              });

              assert.ok(lock);

              deletes++;

              return { result: "ok" };
            },
          });

          const result = await processor.runOne();

          const state = await getState(fixture);

          assert.equal(result.status, "completed");
          assert.equal(deletes, 1);

          assert.ok(
            state.tracking.deletionFencedAt
          );

          assert.ok(
            state.tracking.cleanupCompletedAt
          );

          assert.equal(
            state.tracking.cleanupProviderResult,
            "ok"
          );

          assert.equal(
            state.job.status,
            "completed"
          );

          assert.equal(
            await Lock.countDocuments({
              publicId: fixture.identity.publicId,
            }),
            0
          );
        }
      );

      // TEST 3

      await t.test(
        "Provider failure preserves fence for retry",
        async () => {
          const fixture = await createFixture();

          const first = makeProcessor({
            destroy: async () => {
              throw new Error(
                "Simulated provider failure"
              );
            },
          });

          const firstResult = await first.runOne();

          const before = await getState(fixture);

          assert.equal(firstResult.status, "retry");

          assert.ok(
            before.tracking.deletionFencedAt
          );

          assert.equal(
            before.tracking.cleanupCompletedAt,
            null
          );

          const originalFence =
            before.tracking.deletionFencedAt.getTime();

          await Queue.updateOne(
            { _id: fixture.job._id },
            {
              $set: {
                nextRetryAt: new Date(
                  Date.now() - 1000
                ),
              },
            }
          );

          const second = makeProcessor({
            destroy: async () => ({
              result: "not found",
            }),
          });

          const result = await second.runOne();

          const after = await getState(fixture);

          assert.equal(result.status, "completed");

          assert.equal(
            after.tracking.deletionFencedAt.getTime(),
            originalFence
          );

          assert.ok(
            after.tracking.cleanupCompletedAt
          );

          assert.equal(
            after.job.status,
            "completed"
          );
        }
      );

      // TEST 4

      await t.test(
        "Existing asset lock blocks another processor",
        async () => {
          const fixture = await createFixture();

          const existingLock =
            await acquireDeletionLock(
              fixture.identity
            );

          assert.ok(existingLock);

          let deletes = 0;

          try {
            const processor = makeProcessor({
              destroy: async () => {
                deletes++;
                return { result: "ok" };
              },
            });

            const result = await processor.runOne();

            const state = await getState(fixture);

            assert.equal(result.status, "retry");
            assert.equal(deletes, 0);

            assert.equal(
              state.tracking.deletionFencedAt,
              null
            );
          } finally {
            await releaseDeletionLock(existingLock);
          }
        }
      );

      // TEST 5

      await t.test(
        "Existing chat reference protects asset",
        async () => {
          const fixture = await createFixture();

          // Synthetic reference in isolated test database.

          await Message.collection.insertOne({
            attachment: {
              publicId: fixture.identity.publicId,
              resourceType: "image",
            },
          });

          let deletes = 0;

          const processor = makeProcessor({
            destroy: async () => {
              deletes++;
              return { result: "ok" };
            },
          });

          const result = await processor.runOne();

          const state = await getState(fixture);

          assert.equal(result.status, "protected");
          assert.equal(deletes, 0);

          assert.equal(
            state.tracking.cleanupCompletedAt,
            null
          );
        }
      );

      // TEST 6

      await t.test(
        "Reference appearing after fence blocks deletion",
        async () => {
          const fixture = await createFixture();

          let deletes = 0;

          const processor = makeProcessor({
            ensureFence: async identity => {
              const confirmed =
                await ensureFailedUploadFence(identity);

              if (confirmed) {
                await Message.collection.insertOne({
                  attachment: {
                    publicId: identity.publicId,
                    resourceType: identity.resourceType,
                  },
                });
              }

              return confirmed;
            },

            destroy: async () => {
              deletes++;
              return { result: "ok" };
            },
          });

          const result = await processor.runOne();

          const state = await getState(fixture);

          assert.equal(result.status, "protected");
          assert.equal(deletes, 0);

          assert.ok(
            state.tracking.deletionFencedAt
          );

          assert.equal(
            state.tracking.cleanupCompletedAt,
            null
          );
        }
      );

      // TEST 7

      await t.test(
        "Lost queue lock prevents completion",
        async () => {
          const fixture = await createFixture();

          const processor = makeProcessor({
            destroy: async () => {
              await Queue.updateOne(
                { _id: fixture.job._id },
                {
                  $set: {
                    lockToken: randomUUID(),

                    lockedUntil: new Date(
                      Date.now() + 300000
                    ),
                  },
                }
              );

              return { result: "ok" };
            },
          });

          const result = await processor.runOne();

          const state = await getState(fixture);

          assert.equal(result.status, "lock_lost");

          assert.equal(
            state.tracking.cleanupCompletedAt,
            null
          );

          assert.equal(
            state.job.status,
            "processing"
          );

          assert.ok(
            state.tracking.deletionFencedAt
          );
        }
      );

      // TEST 8

      await t.test(
        "Expired asset lock prevents completion",
        async () => {
          const fixture = await createFixture();

          const processor = makeProcessor({
            destroy: async () => {

              await Lock.updateOne(
                {
                  publicId: fixture.identity.publicId,
                  resourceType: "image",
                },
                {
                  $set: {
                    lockedUntil: new Date(
                      Date.now() - 1000
                    ),
                  },
                }
              );

              return { result: "ok" };
            },
          });

          const result = await processor.runOne();

          const state = await getState(fixture);

          assert.equal(result.status, "retry");

          assert.equal(
            state.tracking.cleanupCompletedAt,
            null
          );

          assert.ok(
            state.tracking.deletionFencedAt
          );
        }
      );

    } finally {

      try {
        if (
          mongoose.connection.readyState === 1 &&
          mongoose.connection.name === dbName &&
          /^mc_fence_test_[a-f0-9]{16}$/.test(dbName)
        ) {
          await mongoose.connection.db.dropDatabase();

          console.log(
            "TEMPORARY TEST DATABASE: REMOVED"
          );
        }
      } finally {
        await mongoose.disconnect();
      }
    }
  }
);
