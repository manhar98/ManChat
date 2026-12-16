const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const {
  createSavedMediaPublicId,
} = require("../utils/savedMediaAssetIdentity");

const {
  isReservedSavedAsset,
  assertNormalMediaAsset,
  assertSavedMediaAsset,
  assertUploadAssetIdentity,
} = require("../utils/savedMediaReferenceGuard");

const savedId =
  createSavedMediaPublicId("image", "png");

const normalId =
  "man-chat/media/" + randomUUID();

test("Dedicated asset prefix is reserved", () => {
  assert.equal(
    isReservedSavedAsset(savedId),
    true
  );
});

test("Normal chat asset is not reserved", () => {
  assert.equal(
    isReservedSavedAsset(normalId),
    false
  );
});

test("Malformed reserved asset remains protected", () => {
  assert.equal(
    isReservedSavedAsset(
      "man-chat/media/saved-v2/invalid"
    ),
    true
  );
});

test("Uppercase reserved namespace protected", () => {
  assert.equal(
    isReservedSavedAsset(savedId.toUpperCase()),
    true
  );
});

test("Normal media reference accepted", () => {
  assert.equal(
    assertNormalMediaAsset({
      publicId: normalId,
      resourceType: "image",
    }),
    true
  );
});

test("Saved media cannot be reused in normal chat", () => {
  assert.throws(
    () => assertNormalMediaAsset({
      publicId: savedId,
      resourceType: "image",
    }),
    /reuse is not allowed/
  );
});

test("Missing attachment rejected", () => {
  assert.throws(
    () => assertNormalMediaAsset(null)
  );
});

test("Valid dedicated saved image accepted", () => {
  assert.equal(
    assertSavedMediaAsset({
      publicId: savedId,
      resourceType: "image",
    }),
    true
  );
});

test("Normal asset rejected as dedicated saved media", () => {
  assert.throws(
    () => assertSavedMediaAsset({
      publicId: normalId,
      resourceType: "image",
    })
  );
});

test("Normal provider response accepted", () => {
  assert.equal(
    assertUploadAssetIdentity({
      publicId: normalId,
      resourceType: "image",
      result: {
        public_id: normalId,
        resource_type: "image",
      },
    }),
    true
  );
});

test("Saved provider response accepted", () => {
  assert.equal(
    assertUploadAssetIdentity({
      publicId: savedId,
      resourceType: "image",
      savedUpload: true,
      result: {
        public_id: savedId,
        resource_type: "image",
      },
    }),
    true
  );
});

test("Provider public ID mismatch rejected", () => {
  assert.throws(
    () => assertUploadAssetIdentity({
      publicId: normalId,
      resourceType: "image",
      result: {
        public_id: savedId,
        resource_type: "image",
      },
    }),
    /identity mismatch/
  );
});

test("Provider resource type mismatch rejected", () => {
  assert.throws(
    () => assertUploadAssetIdentity({
      publicId: savedId,
      resourceType: "image",
      savedUpload: true,
      result: {
        public_id: savedId,
        resource_type: "video",
      },
    }),
    /identity mismatch/
  );
});

test("Dedicated PDF forwarding requires independent asset", () => {
  const pdfId =
    createSavedMediaPublicId("raw", "pdf");

  assert.throws(
    () => assertNormalMediaAsset({
      publicId: pdfId,
      resourceType: "raw",
    }),
    /reuse is not allowed/
  );

  assert.equal(
    assertNormalMediaAsset({
      publicId:
        "man-chat/media/" + randomUUID() + ".pdf",
      resourceType: "raw",
    }),
    true
  );
});

test("Reserved asset rejected even with matching provider ID", () => {
  assert.throws(
    () => assertUploadAssetIdentity({
      publicId: savedId,
      resourceType: "image",
      savedUpload: false,
      result: {
        public_id: savedId,
        resource_type: "image",
      },
    }),
    /reuse is not allowed/
  );
});
