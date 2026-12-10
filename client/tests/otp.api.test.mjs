
import test from "node:test";
import assert from "node:assert/strict";

import {
  createOtpApi,
} from "../src/utils/otpApi.js";

const phone = "6000000001";
const token = "a".repeat(64);

const baseUrl =
  "http://localhost:5000/";

// MOCK API RESPONSE

function setup(
  data,
  status = 200,
  headers = {}
) {
  const calls = [];

  const api = createOtpApi({
    baseUrl,

    fetchImpl: async (url, options) => {
      calls.push({
        url,
        options,
        body: JSON.parse(options.body),
      });

      return new Response(
        JSON.stringify(data),
        {
          status,
          headers,
        }
      );
    },
  });

  return { api, calls };
}

// TEST 1 — SEND OTP

test(
  "Send registration OTP and read timers",
  async () => {
    const { api, calls } = setup(
      {
        success: true,
        expiresIn: 300,
        resendAfter: 60,
      },
      201
    );

    assert.deepEqual(
      await api.sendOTP(phone, "register"),
      {
        expiresIn: 300,
        resendAfter: 60,
      }
    );

    assert.equal(
      calls[0].url,
      "http://localhost:5000/api/otp/send-otp"
    );

    assert.equal(
      calls[0].options.method,
      "POST"
    );

    assert.deepEqual(
      calls[0].body,
      {
        phone,
        purpose: "register",
      }
    );
  }
);

// TEST 2 — VERIFY OTP

test(
  "Verify password reset OTP and return grant",
  async () => {
    const { api, calls } = setup({
      success: true,
      verificationToken: token,
    });

    assert.deepEqual(
      await api.verifyOTP(
        phone,
        "012345",
        "reset-password"
      ),
      {
        verificationToken: token,
      }
    );

    assert.equal(
      calls[0].url,
      "http://localhost:5000/api/otp/verify-otp"
    );

    assert.deepEqual(
      calls[0].body,
      {
        phone,
        otp: "012345",
        purpose: "reset-password",
      }
    );
  }
);

// TEST 3 — INVALID INPUT

test(
  "Reject invalid input before network call",
  async () => {
    const { api, calls } = setup({});

    await assert.rejects(
      api.sendOTP("123", "register"),
      /mobile number/
    );

    await assert.rejects(
      api.sendOTP(phone, "login"),
      /purpose/
    );

    await assert.rejects(
      api.verifyOTP(phone, "123", "register"),
      /6 digit/
    );

    assert.equal(calls.length, 0);
  }
);

// TEST 4 — RATE LIMIT

test(
  "Preserve rate limit status and retry time",
  async () => {
    const { api } = setup(
      {
        success: false,
        message: "Too many requests",
      },
      429,
      {
        "Retry-After": "60",
      }
    );

    await assert.rejects(
      api.sendOTP(phone, "register"),

      (error) =>
        error.status === 429 &&
        error.retryAfter === 60
    );
  }
);

// TEST 5 — INVALID VERIFICATION TOKEN

test(
  "Reject malformed verification grant",
  async () => {
    const { api } = setup({
      success: true,
      verificationToken: "bad-token",
    });

    await assert.rejects(
      api.verifyOTP(
        phone,
        "123456",
        "register"
      ),
      /Invalid verification response/
    );
  }
);

// TEST 6 — INVALID TIMER RESPONSE

test(
  "Reject missing timer data",
  async () => {
    const { api } = setup(
      {
        success: true,
      },
      201
    );

    await assert.rejects(
      api.sendOTP(phone, "register"),
      /Invalid OTP server response/
    );
  }
);

// TEST 7 — NETWORK FAILURE

test(
  "Handle network failure without automatic retry",
  async () => {
    let calls = 0;

    const api = createOtpApi({
      baseUrl,

      fetchImpl: async () => {
        calls++;
        throw new Error("Offline");
      },
    });

    await assert.rejects(
      api.sendOTP(phone, "register"),
      /Unable to connect/
    );

    assert.equal(calls, 1);
  }
);
