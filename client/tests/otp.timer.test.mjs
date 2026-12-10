
import test from "node:test";
import assert from "node:assert/strict";

import {
  remainingSeconds,
  formatCountdown,
  getRetrySeconds,
} from "../src/utils/otpTimer.js";

// TEST 1

test("60 second resend countdown", () => {
  const now = 100000;

  assert.equal(
    remainingSeconds(now + 60000, now),
    60
  );
});

// TEST 2

test("Five minute OTP expiry", () => {
  const now = 100000;

  assert.equal(
    remainingSeconds(now + 300000, now),
    300
  );
});

// TEST 3

test("Expired timer returns zero", () => {
  assert.equal(
    remainingSeconds(1000, 2000),
    0
  );
});

// TEST 4

test("Countdown uses actual elapsed time", () => {
  assert.equal(
    remainingSeconds(60000, 25000),
    35
  );
});

// TEST 5

test("Format countdown correctly", () => {
  assert.equal(formatCountdown(300), "05:00");
  assert.equal(formatCountdown(60), "01:00");
  assert.equal(formatCountdown(9), "00:09");
  assert.equal(formatCountdown(0), "00:00");
});

// TEST 6

test("Respect server retry time", () => {
  assert.equal(
    getRetrySeconds({ retryAfter: 120 }),
    120
  );
});

// TEST 7

test("Fallback retry countdown", () => {
  assert.equal(getRetrySeconds({}), 60);

  assert.equal(
    getRetrySeconds({ retryAfter: -1 }),
    60
  );

  assert.equal(
    getRetrySeconds({ retryAfter: null }),
    60
  );
});
