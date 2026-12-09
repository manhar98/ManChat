const test = require("node:test");
const assert = require("node:assert/strict");
const { verifyOwnership } = require("../services/matrixAccountService");
const mock =
  (data, ok = true) =>
  async (url, opts) => {
    assert.equal(url, "http://127.0.0.1:8008/_matrix/client/v3/account/whoami");
    assert.equal(opts.redirect, "error");
    assert.equal(opts.headers.Authorization, "Bearer abc");
    return { ok, json: async () => data };
  };
test("verified identity", async () =>
  assert.equal(
    await verifyOwnership(
      "abc",
      mock({ user_id: "@alice:manchat.test", device_id: "D" }),
    ),
    "@alice:manchat.test",
  ));
test("reject foreign identity", async () =>
  assert.rejects(
    verifyOwnership(
      "abc",
      mock({ user_id: "@alice:evil.test", device_id: "D" }),
    ),
  ));
test("reject invalid token", async () =>
  assert.rejects(verifyOwnership("abc", mock({}, false))));
test("reject guest", async () =>
  assert.rejects(
    verifyOwnership(
      "abc",
      mock({ user_id: "@alice:manchat.test", device_id: "D", is_guest: true }),
    ),
  ));
test("reject malformed credential", async () =>
  assert.rejects(verifyOwnership("abc\n", () => assert.fail())));
test("reject missing device", async () =>
  assert.rejects(
    verifyOwnership("abc", mock({ user_id: "@alice:manchat.test" })),
  ));
