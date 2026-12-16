const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const {
  SAVED_MEDIA_PREFIX,
  createSavedMediaPublicId,
  isDedicatedSavedAsset,
} = require("../utils/savedMediaAssetIdentity");

test("Dedicated saved media prefix", () => {
  assert.equal(
    SAVED_MEDIA_PREFIX,
    "man-chat/media/saved-v2/"
  );
});

test("Saved image identity accepted", () => {
  const id = createSavedMediaPublicId("image", "png");
  assert.equal(isDedicatedSavedAsset(id, "image"), true);
});

test("Saved video identity accepted", () => {
  const id = createSavedMediaPublicId("video", "mp4");
  assert.equal(isDedicatedSavedAsset(id, "video"), true);
});

test("Saved audio identity accepted", () => {
  const id = createSavedMediaPublicId("video", "mp3");
  assert.equal(isDedicatedSavedAsset(id, "video"), true);
});

test("PDF identity accepted", () => {
  const id = createSavedMediaPublicId("raw", "pdf");
  assert.ok(id.endsWith(".pdf"));
  assert.equal(isDedicatedSavedAsset(id, "raw"), true);
});

test("Word document identity accepted", () => {
  const id = createSavedMediaPublicId("raw", "docx");
  assert.equal(isDedicatedSavedAsset(id, "raw"), true);
});

test("Excel document identity accepted", () => {
  const id = createSavedMediaPublicId("raw", "xlsx");
  assert.equal(isDedicatedSavedAsset(id, "raw"), true);
});

test("Old chat asset rejected", () => {
  const id = "man-chat/media/" + randomUUID();

  assert.equal(
    isDedicatedSavedAsset(id, "image"),
    false
  );
});

test("External folder asset rejected", () => {
  assert.equal(
    isDedicatedSavedAsset(
      "external/" + randomUUID(),
      "image"
    ),
    false
  );
});

test("Invalid resource type rejected", () => {
  assert.throws(() =>
    createSavedMediaPublicId("unknown", "png")
  );
});

test("Unsupported document extension rejected", () => {
  assert.throws(() =>
    createSavedMediaPublicId("raw", "exe")
  );
});

test("Suspicious public ID rejected", () => {
  assert.equal(
    isDedicatedSavedAsset(
      SAVED_MEDIA_PREFIX + "../profile",
      "image"
    ),
    false
  );
});

test("Malformed UUID rejected", () => {
  assert.equal(
    isDedicatedSavedAsset(
      SAVED_MEDIA_PREFIX + "invalid-id",
      "image"
    ),
    false
  );
});

test("Raw asset without extension rejected", () => {
  assert.equal(
    isDedicatedSavedAsset(
      SAVED_MEDIA_PREFIX + randomUUID(),
      "raw"
    ),
    false
  );
});

test("New uploads receive unique public IDs", () => {
  const ids = new Set();

  for (let i = 0; i < 100; i++) {
    ids.add(
      createSavedMediaPublicId("image", "png")
    );
  }

  assert.equal(ids.size, 100);
});
