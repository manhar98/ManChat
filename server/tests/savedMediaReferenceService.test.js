const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const {
  validatePublicId,
  findAssetReferences,
  checkAssetProtection,
} = require("../services/savedMediaReferenceService");

const publicId = "man-chat/media/test-file";

function mockModels(active = []) {
  const names = [
    "Message",
    "GroupMessage",
    "SavedMessage",
    "Status",
    "Group",
    "User",
  ];

  return Object.fromEntries(
    names.map(name => [
      name,
      {
        exists: async () =>
          active.includes(name)
            ? { _id: "test-reference" }
            : null,
      },
    ])
  );
}

// TEST 1
test("Valid media public ID accepted", () => {
  assert.equal(
    validatePublicId(publicId),
    true
  );
});

// TEST 2
test("External public ID rejected", () => {
  assert.throws(() =>
    validatePublicId("external/private-file")
  );
});

// TEST 3
test("Personal chat reference protected", async () => {
  const result = await checkAssetProtection(
    publicId,
    {},
    mockModels(["Message"])
  );

  assert.equal(result.protected, true);
  assert.deepEqual(
    result.references,
    ["personal_chat"]
  );
});

// TEST 4
test("Group chat reference protected", async () => {
  const result = await checkAssetProtection(
    publicId,
    {},
    mockModels(["GroupMessage"])
  );

  assert.equal(result.protected, true);
  assert.deepEqual(
    result.references,
    ["group_chat"]
  );
});

// TEST 5
test("Saved message reference protected", async () => {
  const result = await checkAssetProtection(
    publicId,
    {},
    mockModels(["SavedMessage"])
  );

  assert.equal(result.protected, true);
  assert.deepEqual(
    result.references,
    ["saved_messages"]
  );
});

// TEST 6
test("Status reference protected", async () => {
  const result = await checkAssetProtection(
    publicId,
    {},
    mockModels(["Status"])
  );

  assert.equal(result.protected, true);
  assert.deepEqual(result.references, ["status"]);
});

// TEST 7
test("Group photo protected", async () => {
  const result = await checkAssetProtection(
    publicId,
    {},
    mockModels(["Group"])
  );

  assert.equal(result.protected, true);
  assert.deepEqual(
    result.references,
    ["group_photo"]
  );
});

// TEST 8
test("Profile photo protected", async () => {
  const result = await checkAssetProtection(
    publicId,
    {},
    mockModels(["User"])
  );

  assert.equal(result.protected, true);
  assert.deepEqual(
    result.references,
    ["profile_photo"]
  );
});

// TEST 9
test("Multiple module references detected", async () => {
  const references = await findAssetReferences(
    publicId,
    {},
    mockModels([
      "Message",
      "GroupMessage",
      "SavedMessage",
      "Status",
    ])
  );

  assert.equal(references.length, 4);
});

// TEST 10
test("Unreferenced asset passes reference check", async () => {
  const result = await checkAssetProtection(
    publicId,
    {},
    mockModels()
  );

  assert.equal(result.checked, true);
  assert.equal(result.protected, false);
  assert.equal(
    result.reason,
    "NO_REFERENCES_FOUND"
  );
});

// TEST 11
test("Database error blocks deletion", async () => {
  const models = mockModels();

  models.Message.exists = async () => {
    throw new Error("Database unavailable");
  };

  const result = await checkAssetProtection(
    publicId,
    {},
    models
  );

  assert.equal(result.checked, false);
  assert.equal(result.protected, true);
  assert.equal(
    result.reason,
    "REFERENCE_CHECK_FAILED"
  );
});

// TEST 12
test("Invalid exclusion ID blocks deletion", async () => {
  const result = await checkAssetProtection(
    publicId,
    {
      excludeSavedId: "invalid-id",
    },
    mockModels()
  );

  assert.equal(result.checked, false);
  assert.equal(result.protected, true);
});

// TEST 13
test("Only tombstoned saved record can be excluded", async () => {
  const models = mockModels();

  const savedId = new mongoose.Types.ObjectId();

  let receivedFilter;

  models.SavedMessage.exists = async filter => {
    receivedFilter = filter;
    return null;
  };

  await findAssetReferences(
    publicId,
    {
      excludeSavedId: savedId,
    },
    models
  );

  assert.equal(
    String(receivedFilter.$nor[0]._id),
    String(savedId)
  );

  assert.deepEqual(
    receivedFilter.$nor[0].deletedAt,
    { $ne: null }
  );
});

// TEST 14
test("Missing reference model blocks deletion", async () => {
  const models = mockModels();

  delete models.Status;

  const result = await checkAssetProtection(
    publicId,
    {},
    models
  );

  assert.equal(result.checked, false);
  assert.equal(result.protected, true);
});