const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { Writable } = require("node:stream");
require("dotenv").config({ quiet: true });

const cloudinary = require("../config/cloudinary");
const uploadMedia = require("../utils/uploadMedia");
const { assertNormalMediaAsset, isReservedSavedAsset } = require("../utils/savedMediaReferenceGuard");

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXioAAAAASUVORK5CYII=", "base64");
function file() {
  return { buffer: Buffer.from(png), originalname:"forward.png", mimetype:"image/png", size:png.length };
}
function mockUpload(t, override) {
  const calls=[];
  t.mock.method(cloudinary.uploader,"upload_stream",(options, callback)=>{
    calls.push(options);
    return new Writable({
      write(_chunk,_encoding,done){ done(); },
      final(done){
        callback(null, {
          public_id: override || options.public_id,
          resource_type: options.resource_type,
          format:"png",
        });
        done();
      },
    });
  });
  return calls;
}

test("Downloaded file reupload receives independent ordinary asset identity", async t=>{
  const calls=mockUpload(t);
  const original = "man-chat/media/saved-v2/"+randomUUID();
  const first=await uploadMedia(file());
  const second=await uploadMedia(file());
  assert.equal(calls.length,2);
  for(const asset of [first,second]){
    assert.equal(asset.messageType,"image");
    assert.notEqual(asset.attachment.publicId,original);
    assert.equal(isReservedSavedAsset(asset.attachment.publicId),false);
    assert.equal(assertNormalMediaAsset(asset.attachment),true);
    assert.equal(asset.attachment.fileSize,png.length);
  }
  assert.notEqual(first.attachment.publicId,second.attachment.publicId);
  assert.equal(calls[0].overwrite,false);
  assert.equal(calls[0].type,"authenticated");
});

test("Ordinary upload rejects provider returning saved original identity", async t=>{
  const original="man-chat/media/saved-v2/"+randomUUID();
  mockUpload(t,original);
  await assert.rejects(()=>uploadMedia(file()),/Cloudinary asset identity mismatch/);
});

test("Reserved saved assets cannot be reused as normal chat attachments", ()=>{
  const publicId="man-chat/media/saved-v2/"+randomUUID();
  assert.throws(()=>assertNormalMediaAsset({publicId,resourceType:"image"}),/Saved media asset reuse is not allowed/);
  assert.throws(()=>assertNormalMediaAsset({publicId:publicId.toUpperCase(),resourceType:"image"}),/Saved media asset reuse is not allowed/);
});
