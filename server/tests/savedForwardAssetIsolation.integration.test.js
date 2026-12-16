const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { randomUUID } = require("node:crypto");
const { Writable } = require("node:stream");
require("dotenv").config({ quiet: true });

const cloudinary = require("../config/cloudinary");
const uploadMedia = require("../utils/uploadMedia");
const SavedMessage = require("../models/SavedMessage");
const Tracking = require("../models/SavedUploadTracking");
const Lock = require("../models/SavedMediaDeletionLock");
const Message = require("../models/Message");
const { getStorageUsage } = require("../services/savedMessageQuotaService");
const { createUserDeletedMediaExecutor } = require("../services/savedUserDeletedMediaExecutor");

const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXioAAAAASUVORK5CYII=","base64");

test("Original saved file cleanup preserves independently reuploaded chat copy", {timeout:120000}, async t=>{
  const dbName="mc_forward_"+randomUUID().replace(/-/g,"").slice(0,16);
  assert.ok(process.env.MONGO_URI);
  try{
    await mongoose.connect(process.env.MONGO_URI,{dbName,serverSelectionTimeoutMS:15000});
    assert.equal(mongoose.connection.name,dbName);
    await Promise.all([SavedMessage.init(),Tracking.init(),Lock.init(),Message.init()]);
    console.log("ISOLATED DATABASE READY; PROVIDER MOCK ONLY");

    const owner=new mongoose.Types.ObjectId();
    const receiver=new mongoose.Types.ObjectId();
    const publicId="man-chat/media/saved-v2/"+randomUUID();
    const simulatedAssets=new Map([[publicId,Buffer.from(png)]]);
    const item=await SavedMessage.create({
      owner,messageType:"image",deletedAt:null,
      attachment:{publicId,resourceType:"image",format:"png",fileName:"forward.png",fileSize:png.length,mimeType:"image/png"},
    });
    const tracking=await Tracking.create({
      owner,publicId,resourceType:"image",fileSize:png.length,status:"committed",
      savedMessageId:item._id,leaseToken:randomUUID(),leaseUntil:new Date(Date.now()-1000),
      providerCompletedAt:new Date(Date.now()-2000),completedAt:new Date(Date.now()-1000),
    });
    // Mock the actual ordinary upload helper, not the original Cloudinary asset reference.
    t.mock.method(cloudinary.uploader,"upload_stream",(options,callback)=>{
      const chunks=[];
      return new Writable({
        write(chunk,_encoding,done){chunks.push(Buffer.from(chunk));done();},
        final(done){
          simulatedAssets.set(options.public_id,Buffer.concat(chunks));
          callback(null,{public_id:options.public_id,resource_type:options.resource_type,format:"png"});
          done();
        },
      });
    });
    const forwarded=await uploadMedia({
      buffer:Buffer.from(simulatedAssets.get(publicId)),originalname:"forward.png",
      mimetype:"image/png",size:png.length,
    });
    const forwardedId=forwarded.attachment.publicId;
    assert.notEqual(forwardedId,publicId);
    assert.deepEqual(simulatedAssets.get(forwardedId),png);
    const chat=await Message.create({
      sender:owner,receiver,text:"Forwarded file",messageType:forwarded.messageType,
      attachment:forwarded.attachment,isVoiceMessage:false,duration:0,isForwarded:false,
      replyTo:null,status:"sent",
    });
    assert.equal((await getStorageUsage(owner)).usedBytes,png.length);
    await SavedMessage.updateOne({_id:item._id},{$set:{deletedAt:new Date()}});
    const tombstone=await SavedMessage.findById(item._id);
    assert.ok(tombstone.deletedAt);
    const destroyed=[];
    const executor=createUserDeletedMediaExecutor({
      allowDeletion:true,
      destroy:async id=>{
        destroyed.push(id);
        return {result:simulatedAssets.delete(id)?"ok":"not found"};
      },
    });
    const result=await executor.run(tombstone);
    assert.equal(result.status,"completed");
    assert.deepEqual(destroyed,[publicId]);
    assert.equal(simulatedAssets.has(publicId),false);
    assert.deepEqual(simulatedAssets.get(forwardedId),png);
    assert.equal(await SavedMessage.findById(item._id),null);
    assert.ok((await Tracking.findById(tracking._id)).cleanupCompletedAt);
    assert.equal((await getStorageUsage(owner)).usedBytes,0);
    const retained=await Message.findById(chat._id);
    assert.ok(retained);
    assert.equal(retained.attachment.publicId,forwardedId);
  } finally {
    try{
      if(mongoose.connection.readyState===1 && mongoose.connection.name===dbName && /^mc_forward_[a-f0-9]{16}$/.test(dbName)){
        await mongoose.connection.dropDatabase();
        console.log("TEMPORARY TEST DATABASE: REMOVED");
      }
    }finally{await mongoose.disconnect();}
  }
});
