const test = require("node:test");
const assert = require("node:assert/strict");
const dns = require("node:dns");
const { randomUUID } = require("node:crypto");

dns.setServers(["8.8.8.8", "8.8.4.4"]);

require("dotenv").config({ quiet: true });

const mongoose = require("mongoose");

const DeletionLock = require(
  "../models/SavedMediaDeletionLock"
);

const {
  acquireDeletionLock,
  verifyDeletionLock,
  renewDeletionLock,
  releaseDeletionLock,
} = require(
  "../services/savedMediaDeletionLockService"
);

const {
  createSavedMediaPublicId,
} = require("../utils/savedMediaAssetIdentity");

const TEST_DB =
  "mc_test_" +
  randomUUID().replace(/-/g, "").slice(0, 24);

function createIdentity(
  resourceType = "image",
  extension = "png"
) {
  return {
    owner: new mongoose.Types.ObjectId(),

    publicId: createSavedMediaPublicId(
      resourceType,
      extension
    ),

    resourceType,
  };
}

async function expireLock(lock) {
  await DeletionLock.updateOne(
    { _id: lock._id },
    {
      $set: {
        lockedUntil: new Date(Date.now() - 1000),
      },
    }
  );
}

test("Real persistent deletion lock integration", async t => {

  try {
    assert.ok(
      process.env.MONGO_URI,
      "MONGO_URI missing"
    );

    await mongoose.connect(
      process.env.MONGO_URI,
      {
        dbName: TEST_DB,
        serverSelectionTimeoutMS: 15000,
      }
    );

    assert.equal(
      mongoose.connection.name,
      TEST_DB
    );

    await DeletionLock.init();
    await DeletionLock.createIndexes();

    console.log("ISOLATED TEST DATABASE: READY");

    // TEST 1

    await t.test(
      "Unique asset index exists",
      async () => {

        const indexes =
          await DeletionLock.collection.indexes();

        const uniqueIndex = indexes.find(index =>
          index.unique === true &&
          index.key.publicId === 1 &&
          index.key.resourceType === 1 &&
          Object.keys(index.key).length === 2
        );

        assert.ok(uniqueIndex);
      }
    );

    // TEST 2

    await t.test(
      "Valid asset lock acquired",
      async () => {

        const identity = createIdentity();

        const lock =
          await acquireDeletionLock(identity);

        assert.ok(lock);
        assert.ok(lock.lockToken);

        assert.equal(
          lock.publicId,
          identity.publicId
        );

        assert.equal(
          await verifyDeletionLock(lock),
          true
        );
      }
    );

    // TEST 3

    await t.test(
      "Concurrent workers receive only one lock",
      async () => {

        const identity = createIdentity();

        const results = await Promise.all(
          Array.from(
            { length: 10 },
            () => acquireDeletionLock(identity)
          )
        );

        const winners = results.filter(Boolean);

        assert.equal(winners.length, 1);

        assert.equal(
          await DeletionLock.countDocuments({
            publicId: identity.publicId,
            resourceType: identity.resourceType,
          }),
          1
        );
      }
    );

    // TEST 4

    await t.test(
      "Active lock blocks another worker",
      async () => {

        const identity = createIdentity();

        const first =
          await acquireDeletionLock(identity);

        const second =
          await acquireDeletionLock(identity);

        assert.ok(first);
        assert.equal(second, null);
      }
    );

    // TEST 5

    await t.test(
      "Different owner cannot acquire active asset lock",
      async () => {

        const identity = createIdentity();

        const first =
          await acquireDeletionLock(identity);

        const second =
          await acquireDeletionLock({
            ...identity,
            owner: new mongoose.Types.ObjectId(),
          });

        assert.ok(first);
        assert.equal(second, null);
      }
    );

    // TEST 6

    await t.test(
      "Expired lock allows recovery",
      async () => {

        const identity = createIdentity();

        const first =
          await acquireDeletionLock(identity);

        await expireLock(first);

        assert.equal(
          await verifyDeletionLock(first),
          false
        );

        const second =
          await acquireDeletionLock(identity);

        assert.ok(second);

        assert.notEqual(
          first.lockToken,
          second.lockToken
        );

        assert.equal(
          await verifyDeletionLock(second),
          true
        );
      }
    );

    // TEST 7

    await t.test(
      "Expired asset lock cannot be taken by another owner",
      async () => {

        const identity = createIdentity();

        const first =
          await acquireDeletionLock(identity);

        await expireLock(first);

        const second =
          await acquireDeletionLock({
            ...identity,
            owner: new mongoose.Types.ObjectId(),
          });

        assert.equal(second, null);
      }
    );

    // TEST 8

    await t.test(
      "Stale worker cannot release replacement lock",
      async () => {

        const identity = createIdentity();

        const first =
          await acquireDeletionLock(identity);

        await expireLock(first);

        const second =
          await acquireDeletionLock(identity);

        assert.ok(second);

        assert.equal(
          await releaseDeletionLock(first),
          false
        );

        assert.equal(
          await verifyDeletionLock(second),
          true
        );
      }
    );

    // TEST 9

    await t.test(
      "Stale worker cannot renew replacement lock",
      async () => {

        const identity = createIdentity();

        const first =
          await acquireDeletionLock(identity);

        await expireLock(first);

        const second =
          await acquireDeletionLock(identity);

        assert.ok(second);

        assert.equal(
          await renewDeletionLock(first),
          false
        );

        assert.equal(
          await verifyDeletionLock(second),
          true
        );
      }
    );

    // TEST 10

    await t.test(
      "Valid worker can renew its lock",
      async () => {

        const identity = createIdentity();

        const lock =
          await acquireDeletionLock(identity);

        const before = new Date(
          Date.now() + 10000
        );

        await DeletionLock.updateOne(
          { _id: lock._id },
          {
            $set: {
              lockedUntil: before,
            },
          }
        );

        assert.equal(
          await renewDeletionLock(lock),
          true
        );

        const updated =
          await DeletionLock.findById(lock._id);

        assert.ok(
          updated.lockedUntil.getTime() >
          before.getTime()
        );
      }
    );

    // TEST 11

    await t.test(
      "Released lock can be acquired again",
      async () => {

        const identity = createIdentity();

        const first =
          await acquireDeletionLock(identity);

        assert.equal(
          await releaseDeletionLock(first),
          true
        );

        const second =
          await acquireDeletionLock(identity);

        assert.ok(second);

        assert.notEqual(
          first.lockToken,
          second.lockToken
        );
      }
    );

    // TEST 12

    await t.test(
      "Legacy media cannot acquire deletion lock",
      async () => {

        await assert.rejects(
          () => acquireDeletionLock({
            owner: new mongoose.Types.ObjectId(),
            publicId: "man-chat/media/" + randomUUID(),
            resourceType: "image",
          }),
          /Invalid dedicated deletion asset/
        );
      }
    );

    // TEST 13

    await t.test(
      "Dedicated PDF deletion lock works",
      async () => {

        const identity =
          createIdentity("raw", "pdf");

        const lock =
          await acquireDeletionLock(identity);

        assert.ok(lock);

        assert.equal(
          await verifyDeletionLock(lock),
          true
        );

        assert.equal(
          await releaseDeletionLock(lock),
          true
        );
      }
    );

  } finally {

    try {
      if (
        mongoose.connection.readyState === 1 &&
        mongoose.connection.name === TEST_DB
      ) {
        await mongoose.connection.dropDatabase();

        console.log(
          "TEMPORARY TEST DATABASE: REMOVED"
        );
      }

    } finally {
      await mongoose.disconnect();
    }
  }
});
