"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes, createHash } = require("node:crypto");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const SmsOTP = require("../models/SmsOTP");
const { OTP: LegacyOTP } = require("../models/OTP");
const sessionSecurity = require("../utils/sessionSecurity");
const matrixSession = require("../services/matrixSessionService");

const hashToken = (token) =>
  createHash("sha256").update(token, "ascii").digest("hex");

function createResponse() {
  return {
    statusCode: 200,
    data: null,
    status(code) { this.statusCode = code; return this; },
    json(data) { this.data = data; return this; },
  };
}

test("ManChat SMS Authentication Security", async (t) => {
  const grants = [];
  const users = new Map();
  const password = "ManChatTest@12345";
  const existingPhone = "6000000010";
  users.set(existingPhone, {
    _id: "test-existing-user", name: "Existing User", phone: existingPhone,
    isPhoneVerified: true, sessionVersion: 0,
  });

  t.mock.method(sessionSecurity, "validSecret", () => true);
  t.mock.method(sessionSecurity, "issueToken", () => "mock-test-jwt");
  t.mock.method(matrixSession, "options", () => null);
  const matrixMock = t.mock.method(matrixSession, "applyMatrixAction", async () => "not-requested");

  t.mock.method(User, "findOne", async ({ phone }) => users.get(phone) || null);
  const createUserMock = t.mock.method(User, "create", async (data) => {
    const user = { _id: "user-" + data.phone, sessionVersion: 0, ...data };
    users.set(data.phone, user);
    return user;
  });
  const updateUserMock = t.mock.method(User, "updateOne", async (filter, update) => {
    const user = [...users.values()].find((item) => item._id === filter._id);
    if (!user) return { matchedCount: 0 };
    Object.assign(user, update.$set || {});
    user.sessionVersion += update.$inc?.sessionVersion || 0;
    return { matchedCount: 1, modifiedCount: 1 };
  });

  // Mock the database only; the real consumeGrant function still runs.
  t.mock.method(SmsOTP, "findOneAndUpdate", async (filter, update) => {
    const grant = grants.find((item) =>
      item.phone === filter.phone &&
      item.purpose === filter.purpose &&
      item.state === filter.state &&
      item.isVerified === filter.isVerified &&
      item.verificationGrantHash === filter.verificationGrantHash &&
      item.expiresAt > filter.expiresAt.$gt
    );
    if (!grant) return null;
    Object.assign(grant, update.$set || {});
    for (const key of Object.keys(update.$unset || {})) delete grant[key];
    return grant;
  });
  const deleteMock = t.mock.method(SmsOTP, "findOneAndDelete", async () => {
    throw new Error("SMS challenge must retain its cooldown");
  });
  const legacyMock = t.mock.method(LegacyOTP, "findOneAndDelete", async () => {
    throw new Error("Legacy OTP must not be used");
  });
  const legacyUpdateMock = t.mock.method(LegacyOTP, "findOneAndUpdate", async () => {
    throw new Error("Legacy OTP must not be used");
  });

  // Load after mocks are installed; no controller or grant logic is mocked.
  const { registerUser, resetPassword } = require("../controllers/authController");

  function createGrant(phone, purpose, expiresIn = 300000) {
    const token = randomBytes(32).toString("hex");
    const now = Date.now();
    grants.push({
      phone, purpose, state: "verified", isVerified: true,
      verificationGrantHash: hashToken(token),
      nextSendAt: new Date(now + 60000),
      expiresAt: new Date(now + expiresIn),
    });
    return token;
  }

  async function register(phone, verificationToken) {
    const res = createResponse();
    await registerUser({ body: { name: "ManChat Test User", phone, password, verificationToken } }, res);
    return res;
  }

  let disconnectCount = 0;
  async function reset(phone, verificationToken) {
    const res = createResponse();
    await resetPassword({
      body: { phone, password, verificationToken },
      app: { get: () => ({ in: () => ({ disconnectSockets: () => { disconnectCount++; } }) }) },
    }, res);
    return res;
  }

  function assertRejected(result) {
    assert.equal(result.statusCode, 400);
    assert.equal(result.data.success, false);
  }

  function assertUnconsumed(token) {
    const grant = grants.find((item) => item.verificationGrantHash === hashToken(token));
    assert.ok(grant, "Rejected request must not consume a grant");
    assert.equal(grant.state, "verified");
    assert.equal(grant.isVerified, true);
  }

  function assertConsumed(phone, purpose, token, originalCooldown) {
    const grant = grants.find((item) => item.phone === phone && item.purpose === purpose);
    assert.ok(grant, "Challenge must remain to preserve cooldown");
    assert.equal(grant.state, "consumed");
    assert.equal(grant.isVerified, false);
    assert.equal(grant.verificationGrantHash, undefined);
    assert.equal(grant.providerRequestId, undefined);
    assert.equal(grant.nextSendAt.getTime(), originalCooldown);
    assert.equal(grants.some((item) => item.verificationGrantHash === hashToken(token)), false);
  }

  await t.test("Block registration without OTP grant", async () => {
    assertRejected(await register("6000000011"));
    assert.equal(createUserMock.mock.callCount(), 0);
  });

  await t.test("Block grant with wrong purpose", async () => {
    const phone = "6000000012";
    const token = createGrant(phone, "reset-password");
    assertRejected(await register(phone, token));
    assertUnconsumed(token);
    assert.equal(createUserMock.mock.callCount(), 0);
  });

  await t.test("Block grant with wrong mobile number", async () => {
    const token = createGrant("6000000013", "register");
    assertRejected(await register("6000000014", token));
    assertUnconsumed(token);
    assert.equal(createUserMock.mock.callCount(), 0);
  });

  await t.test("Block expired verification grant", async () => {
    const phone = "6000000015";
    const token = createGrant(phone, "register", -1000);
    assertRejected(await register(phone, token));
    assertUnconsumed(token);
    assert.equal(createUserMock.mock.callCount(), 0);
  });

  await t.test("Allow registration with valid SMS grant", async () => {
    const phone = "6000000016";
    const token = createGrant(phone, "register");
    const originalCooldown = grants.find((item) => item.phone === phone).nextSendAt.getTime();
    const result = await register(phone, token);
    assert.equal(result.statusCode, 201);
    assert.equal(result.data.success, true);
    assert.equal(result.data.user.isPhoneVerified, true);
    assert.equal(result.data.token, "mock-test-jwt");
    assert.equal(createUserMock.mock.callCount(), 1);
    const saved = users.get(phone);
    assert.notEqual(saved.password, password);
    assert.equal(await bcrypt.compare(password, saved.password), true);
    assertConsumed(phone, "register", token, originalCooldown);
  });

  await t.test("Block password reset without OTP", async () => {
    assertRejected(await reset(existingPhone));
    assert.equal(updateUserMock.mock.callCount(), 0);
  });

  await t.test("Allow secure reset and block token replay", async () => {
    const token = createGrant(existingPhone, "reset-password");
    const originalCooldown = grants.find((item) => item.phone === existingPhone).nextSendAt.getTime();
    const result = await reset(existingPhone, token);
    assert.equal(result.statusCode, 200);
    assert.equal(result.data.success, true);
    assert.equal(users.get(existingPhone).sessionVersion, 1);
    assert.equal(await bcrypt.compare(password, users.get(existingPhone).password), true);
    assert.equal(disconnectCount, 1);
    assert.equal(matrixMock.mock.callCount(), 1);
    assertConsumed(existingPhone, "reset-password", token, originalCooldown);
    assertRejected(await reset(existingPhone, token));
    assert.equal(updateUserMock.mock.callCount(), 1);
    assert.equal(disconnectCount, 1);
    assert.equal(matrixMock.mock.callCount(), 1);
  });

  await t.test("Never consume legacy development OTP", () => {
    assert.equal(legacyMock.mock.callCount(), 0);
    assert.equal(legacyUpdateMock.mock.callCount(), 0);
    assert.equal(deleteMock.mock.callCount(), 0);
  });
});
