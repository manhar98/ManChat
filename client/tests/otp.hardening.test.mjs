import test from "node:test";
import assert from "node:assert/strict";
import { createOtpApi } from "../src/utils/otpApi.js";
import { createCooldownStore, remainingSeconds, formatCountdown } from "../src/utils/otpTimer.js";

const phone = "6000000001";
const other = "6000000002";
const purpose = "register";
const now = 100000;

function reply(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers });
}

test("Cooldown survives component remount and number switching in the same module", () => {
  const store = createCooldownStore();
  store.extend(phone, purpose, "send", 60, now);
  assert.equal(store.get(other, purpose, "send", now + 10000), 0);
  assert.equal(remainingSeconds(store.get(phone, purpose, "send", now + 10000), now + 10000), 50);
});
test("Cooldown is isolated by purpose and action", () => {
  const store = createCooldownStore();
  store.extend(phone, purpose, "send", 60, now);
  assert.equal(store.get(phone, "reset-password", "send", now), 0);
  assert.equal(store.get(phone, purpose, "verify", now), 0);
});
test("A shorter retry does not shorten an active cooldown", () => {
  const store = createCooldownStore();
  assert.equal(store.extend(phone, purpose, "send", 120, now), now + 120000);
  assert.equal(store.extend(phone, purpose, "send", 10, now + 10000), now + 120000);
});
test("Expired cooldown is removed", () => {
  const store = createCooldownStore();
  store.extend(phone, purpose, "send", 60, now);
  assert.equal(store.get(phone, purpose, "send", now + 60000), 0);
});
test("Countdown uses elapsed wall time after tab resumes", () => {
  assert.equal(formatCountdown(remainingSeconds(now + 300000, now + 257000)), "00:43");
});
test("HTTP 429 preserves numeric Retry-After", async () => {
  const api = createOtpApi({ fetchImpl: async () => reply({ success: false }, 429, { "Retry-After": "120" }) });
  await assert.rejects(api.sendOTP(phone, purpose), e => e.status === 429 && e.retryAfter === 120);
});
test("HTTP 429 accepts retry seconds from JSON if header is unavailable", async () => {
  const api = createOtpApi({ fetchImpl: async () => reply({ success: false, retryAfter: 90 }, 429) });
  await assert.rejects(api.sendOTP(phone, purpose), e => e.status === 429 && e.retryAfter === 90);
});
test("Timeout aborts request without sending a second request", async () => {
  let calls = 0;
  const api = createOtpApi({ requestTimeoutMs: 10, fetchImpl: async (_url, options) => {
    calls++;
    return new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
  } });
  await assert.rejects(api.sendOTP(phone, purpose), e => e.code === "OTP_TIMEOUT");
  assert.equal(calls, 1);
});
test("Network failure does not automatically retry OTP", async () => {
  let calls = 0;
  const api = createOtpApi({ fetchImpl: async () => { calls++; throw new Error("offline"); } });
  await assert.rejects(api.sendOTP(phone, purpose), /Unable to connect/);
  assert.equal(calls, 1);
});
test("Invalid JSON response is rejected safely", async () => {
  const api = createOtpApi({ fetchImpl: async () => new Response("not-json", { status: 502 }) });
  await assert.rejects(api.sendOTP(phone, purpose), e => e.status === 502);
});
test("Successful send and verify retain original API contract", async () => {
  const token = "a".repeat(64);
  const api = createOtpApi({ fetchImpl: async (url, options) => {
    assert.ok(options.signal instanceof AbortSignal);
    const body = JSON.parse(options.body);
    assert.equal(body.phone, phone);
    assert.equal(body.purpose, purpose);
    if (url.endsWith("send-otp")) return reply({ success: true, expiresIn: 300, resendAfter: 60 }, 201);
    assert.equal(body.otp, "012345");
    return reply({ success: true, verificationToken: token });
  } });
  assert.deepEqual(await api.sendOTP(phone, purpose), { expiresIn: 300, resendAfter: 60 });
  assert.deepEqual(await api.verifyOTP(phone, "012345", purpose), { verificationToken: token });
});
