
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");

const apiSecurity = require(
  "../middleware/apiSecurity"
);

const smsService = require(
  "../services/smsService"
);

// COMPLETE OTP ROUTES SECURITY TEST

test("ManChat SMS OTP Routes Security", async (t) => {
  const app = express();

  const origin = "http://localhost:5173";

  // PREVENT REAL SMS REQUESTS DURING TESTING

  const sendMock = t.mock.method(
    smsService,
    "sendSMSOTP",
    async () => {
      throw new Error(
        "Real SMS is disabled during testing"
      );
    }
  );

  const verifyMock = t.mock.method(
    smsService,
    "verifySMSOTP",
    async () => {
      throw new Error(
        "Real verification is disabled during testing"
      );
    }
  );

  const otpRoutes = require(
    "../routes/otpRoutes"
  );

  // INSTALL EXISTING API SECURITY

  apiSecurity.install(app, origin);

  app.use(
    express.json({ limit: "100kb" })
  );

  app.use(apiSecurity.parserError);

  apiSecurity.installAfterParsing(app);

  app.use("/api/otp", otpRoutes);

  // START TEMPORARY TEST SERVER

  const server = app.listen(
    0,
    "127.0.0.1"
  );

  t.after(() => {
    server.closeAllConnections();

    return new Promise((resolve) => {
      server.close(resolve);
    });
  });

  if (!server.listening) {
    await new Promise((resolve) => {
      server.once("listening", resolve);
    });
  }

  const port = server.address().port;

  const baseURL =
    `http://127.0.0.1:${port}/api/otp`;

  // REQUEST HELPER

  async function post(
    route,
    body,
    requestOrigin = origin
  ) {
    const response = await fetch(
      `${baseURL}/${route}`,
      {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
          Origin: requestOrigin,
        },

        body: JSON.stringify(body),
      }
    );

    const data = await response.json();

    return {
      status: response.status,
      headers: response.headers,
      data,
    };
  }

  // TEST 1: INVALID MOBILE NUMBER

  await t.test("Reject invalid mobile number", async () => {
    const result = await post(
      "send-otp",
      {
        phone: "12345",
        purpose: "register",
      }
    );

    assert.equal(result.status, 400);
    assert.equal(result.data.success, false);
  });

  // TEST 2: INVALID OTP PURPOSE

  await t.test("Reject invalid OTP purpose", async () => {
    const result = await post(
      "send-otp",
      {
        phone: "6000000001",
        purpose: "invalid-purpose",
      }
    );

    assert.equal(result.status, 400);
    assert.equal(result.data.success, false);
  });

  // TEST 3: INVALID OTP FORMAT

  await t.test("Reject invalid OTP format", async () => {
    const result = await post(
      "verify-otp",
      {
        phone: "6000000002",
        otp: "123",
        purpose: "register",
      }
    );

    assert.equal(result.status, 400);
    assert.equal(result.data.success, false);
  });

  // TEST 4: BLOCK UNAUTHORIZED ORIGIN

  await t.test("Block unauthorized origin", async () => {
    const result = await post(
      "send-otp",
      {
        phone: "6000000003",
        purpose: "register",
      },
      "https://unauthorized.example"
    );

    assert.equal(result.status, 403);
    assert.equal(result.data.success, false);
  });

  // TEST 5: BLOCK NOSQL INJECTION

  await t.test("Block NoSQL injection", async () => {
    const result = await post(
      "verify-otp",
      {
        phone: {
          $ne: null,
        },
        otp: "123456",
        purpose: "register",
      }
    );

    assert.equal(result.status, 400);
    assert.equal(result.data.success, false);
  });

  // TEST 6: SEND OTP RATE LIMIT

  await t.test("Send OTP rate limit", async () => {
    const body = {
      phone: "6000000004",
      purpose: "invalid-purpose",
    };

    for (let i = 0; i < 5; i++) {
      const result = await post(
        "send-otp",
        body
      );

      assert.equal(result.status, 400);
    }

    const blocked = await post(
      "send-otp",
      body
    );

    assert.equal(blocked.status, 429);
    assert.equal(blocked.data.success, false);

    assert.ok(
      blocked.headers.get("retry-after")
    );
  });

  // TEST 7: VERIFY OTP RATE LIMIT

  await t.test("Verify OTP rate limit", async () => {
    const body = {
      phone: "6000000005",
      otp: "invalid",
      purpose: "register",
    };

    for (let i = 0; i < 10; i++) {
      const result = await post(
        "verify-otp",
        body
      );

      assert.equal(result.status, 400);
    }

    const blocked = await post(
      "verify-otp",
      body
    );

    assert.equal(blocked.status, 429);
    assert.equal(blocked.data.success, false);

    assert.ok(
      blocked.headers.get("retry-after")
    );
  });

  // TEST 8: INVALID REQUESTS MUST NOT CALL MSG91

  await t.test("Prevent unwanted SMS API calls", () => {
    assert.equal(
      sendMock.mock.callCount(),
      0
    );

    assert.equal(
      verifyMock.mock.callCount(),
      0
    );
  });
});
