const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");
require("dotenv").config({ quiet: true });
const SavedMessage = require("../models/SavedMessage");
const Tracking = require("../models/SavedUploadTracking");
const Lock = require("../models/SavedMediaDeletionLock");
const Message = require("../models/Message");
const { getStorageUsage } = require("../services/savedMessageQuotaService");
const { createUserDeletedMediaExecutor } = require("../services/savedUserDeletedMediaExecutor");
const { ensureDeletedMediaFence } = require("../services/savedUserDeletedMediaGuard");

async function fixture() {
  const owner = new mongoose.Types.ObjectId();
  const publicId = "man-chat/media/saved-v2/" + randomUUID();
  const item = await SavedMessage.create({
    owner, messageType: "image", deletedAt: new Date(),
    attachment: { publicId, resourceType: "image", format: "png",
      fileName: "mock.png", fileSize: 1024, mimeType: "image/png" },
  });
  const tracking = await Tracking.create({
    owner, publicId, resourceType: "image", fileSize: 1024,
    savedMessageId: item._id, status: "committed",
    leaseToken: randomUUID(), leaseUntil: new Date(Date.now()-1000),
    providerCompletedAt: new Date(Date.now()-2000),
    completedAt: new Date(Date.now()-1000),
  });
  return { item, tracking, owner, publicId };
}
function executor(options = {}) {
  return createUserDeletedMediaExecutor({
    allowDeletion: true,
    destroy: async () => ({ result: "ok" }),
    ...options,
  });
}
test("Real user-deleted media guarded executor", { timeout: 120000 }, async t => {
  const dbName = "mc_userdel_" + randomUUID().replace(/-/g,"").slice(0,16);
  try {
    assert.ok(process.env.MONGO_URI);
    await mongoose.connect(process.env.MONGO_URI, { dbName, serverSelectionTimeoutMS: 15000 });
    assert.equal(mongoose.connection.name, dbName);
    await Promise.all([SavedMessage.init(), Tracking.init(), Lock.init()]);
    console.log("ISOLATED DATABASE: READY; PROVIDER: MOCK ONLY");

    await t.test("Default executor ignores media", async () => {
      const f = await fixture();
      const r = await createUserDeletedMediaExecutor().run(f.item);
      assert.equal(r.status,"disabled");
      const unconfigured = await createUserDeletedMediaExecutor({allowDeletion:true}).run(f.item);
      assert.equal(unconfigured.status,"provider_unconfigured");
      assert.equal((await Tracking.findById(f.tracking._id)).deletionFencedAt, null);
      assert.ok(await SavedMessage.exists({_id:f.item._id}));
    });

    await t.test("Confirmed fenced deletion releases quota atomically", async () => {
      const f = await fixture();
      assert.equal((await getStorageUsage(f.owner)).usedBytes,1024);
      const r = await executor({ destroy: async (id, options) => {
        assert.equal(id,f.publicId);
        assert.equal(options.type,"authenticated");
        assert.ok((await Tracking.findById(f.tracking._id)).deletionFencedAt);
        assert.ok(await Lock.exists({publicId:id,lockedUntil:{$gt:new Date()}}));
        return {result:"ok"};
      }}).run(f.item);
      assert.equal(r.status,"completed");
      assert.equal(r.releasedBytes,1024);
      assert.equal(await SavedMessage.findById(f.item._id),null);
      assert.equal((await getStorageUsage(f.owner)).usedBytes,0);
      const tracked = await Tracking.findById(f.tracking._id);
      assert.ok(tracked.cleanupCompletedAt);
      assert.equal(tracked.cleanupReason,"user_deleted");
      assert.equal(await Lock.exists({publicId:f.publicId}),null);
    });

    await t.test("Unknown provider outcome preserves quota and fence for retry", async () => {
      const f = await fixture();
      const first = await executor({destroy:async()=>({result:"unknown"})}).run(f.item);
      assert.equal(first.status,"retry");
      const before = await Tracking.findById(f.tracking._id);
      assert.ok(before.deletionFencedAt);
      assert.equal(before.cleanupCompletedAt,null);
      assert.equal((await getStorageUsage(f.owner)).usedBytes,1024);
      const second = await executor({destroy:async()=>({result:"not found"})}).run(f.item);
      assert.equal(second.status,"completed");
      const after = await Tracking.findById(f.tracking._id);
      assert.equal(after.deletionFencedAt.getTime(),before.deletionFencedAt.getTime());
      assert.equal(after.cleanupProviderResult,"not found");
    });

    await t.test("Reference appearing after fence blocks provider", async () => {
      const f = await fixture();
      let calls=0;
      const r = await executor({
        ensureFence: async (item, lock) => {
          const ok = await ensureDeletedMediaFence(item, lock);
          await Message.collection.insertOne({attachment:{publicId:f.publicId,resourceType:"image"}});
          return ok;
        },
        destroy:async()=>{calls++;return {result:"ok"};},
      }).run(f.item);
      assert.equal(r.status,"protected");
      assert.equal(calls,0);
      assert.ok(await SavedMessage.exists({_id:f.item._id}));
      assert.equal((await getStorageUsage(f.owner)).usedBytes,1024);
    });

    await t.test("Competing persistent asset lock blocks provider", async () => {
      const f = await fixture();
      await Lock.create({owner:f.owner,publicId:f.publicId,resourceType:"image",
        lockToken:randomUUID(),lockedUntil:new Date(Date.now()+300000)});
      let calls=0;
      const r=await executor({destroy:async()=>{calls++; return {result:"ok"};}}).run(f.item);
      assert.equal(r.status,"retry");
      assert.equal(calls,0);
      assert.equal((await Tracking.findById(f.tracking._id)).deletionFencedAt,null);
    });

    await t.test("Expired lock after provider preserves tombstone and quota", async () => {
      const f = await fixture();
      const r=await executor({destroy:async()=>{
        await Lock.updateOne({publicId:f.publicId},{$set:{lockedUntil:new Date(Date.now()-1000)}});
        return {result:"ok"};
      }}).run(f.item);
      assert.equal(r.status,"retry");
      assert.equal((await Tracking.findById(f.tracking._id)).cleanupCompletedAt,null);
      assert.ok(await SavedMessage.exists({_id:f.item._id}));
      assert.equal((await getStorageUsage(f.owner)).usedBytes,1024);
    });

    await t.test("Restored item before fencing cannot reach provider", async () => {
      const f=await fixture();
      let calls=0;
      const r=await executor({
        ensureFence:async(item,lock)=>{
          await SavedMessage.updateOne({_id:item._id},{$set:{deletedAt:null}});
          return ensureDeletedMediaFence(item,lock);
        },
        destroy:async()=>{calls++;return {result:"ok"};},
      }).run(f.item);
      assert.equal(r.status,"retry");
      assert.equal(calls,0);
      assert.equal((await Tracking.findById(f.tracking._id)).deletionFencedAt,null);
    });
  } finally {
    try {
      if (mongoose.connection.readyState===1 && mongoose.connection.name===dbName &&
          /^mc_userdel_[a-f0-9]{16}$/.test(dbName)) {
        await mongoose.connection.dropDatabase();
        console.log("TEMPORARY TEST DATABASE: REMOVED");
      }
    } finally { await mongoose.disconnect(); }
  }
});
