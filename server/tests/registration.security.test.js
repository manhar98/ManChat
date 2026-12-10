
const test = require("node:test");

const assert = require("node:assert/strict");

const bcrypt = require("bcryptjs");

const User = require("../models/User");

const SmsOTP = require("../models/SmsOTP");

const sessionSecurity = require(
  "../utils/sessionSecurity"
);

function createResponse() {
  return {
    statusCode: 200,
    data: null,

    status(code) {
      this.statusCode = code;
      return this;
    },

    json(data) {
      this.data = data;
      return this;
    },
  };
}

test(
  "ManChat Advanced Registration Security",
  async (t) => {

    const validBody = {
      name: "ManChat Test User",
      phone: "6000000001",
      password: "ManChatTest@12345",
      verificationToken: "a".repeat(64),
    };

    let grantValid = false;
    let existingUser = null;
    let duplicateRace = false;
    let createdUser = null;

    t.mock.method(
      sessionSecurity,
      "validSecret",
      () => true
    );

    t.mock.method(
      sessionSecurity,
      "issueToken",
      () => "mock-test-jwt"
    );

    const grantMock = t.mock.method(
      SmsOTP,
      "findOneAndUpdate",
      async () => {
        if (!grantValid) return null;

        grantValid = false;

        return {
          state: "consumed",
        };
      }
    );

    const lookupMock = t.mock.method(
      User,
      "findOne",
      async () => existingUser
    );

    const hashMock = t.mock.method(
      bcrypt,
      "hash",
      async () => "mock-hashed-password"
    );

    const createMock = t.mock.method(
      User,
      "create",
      async (data) => {
        if (duplicateRace) {
          const error = new Error(
            "Duplicate key"
          );

          error.code = 11000;
          error.keyPattern = { phone: 1 };

          throw error;
        }

        createdUser = {
          _id: "507f1f77bcf86cd799439011",
          ...data,
        };

        return createdUser;
      }
    );

    const {
      registerUser,
    } = require("../controllers/authController");

    async function register(overrides = {}) {
      const res = createResponse();

      await registerUser(
        {
          body: {
            ...validBody,
            ...overrides,
          },
        },
        res
      );

      return res;
    }

    // TEST 1

    await t.test(
      "Reject empty name",
      async () => {
        const res = await register({
          name: "   ",
        });

        assert.equal(res.statusCode, 400);
      }
    );

    // TEST 2

    await t.test(
      "Reject oversized name",
      async () => {
        const res = await register({
          name: "A".repeat(101),
        });

        assert.equal(res.statusCode, 400);
      }
    );

    // TEST 3

    await t.test(
      "Reject invalid mobile number",
      async () => {
        const res = await register({
          phone: "1234567890",
        });

        assert.equal(res.statusCode, 400);
      }
    );

    // TEST 4

    await t.test(
      "Reject short password",
      async () => {
        const res = await register({
          password: "123456",
        });

        assert.equal(res.statusCode, 400);
      }
    );

    // TEST 5

    await t.test(
      "Reject password over 72 UTF-8 bytes",
      async () => {
        const res = await register({
          password: "😀".repeat(30),
        });

        assert.equal(res.statusCode, 400);
      }
    );

    // TEST 6

    await t.test(
      "Reject malformed verification token",
      async () => {
        const res = await register({
          verificationToken: "invalid",
        });

        assert.equal(res.statusCode, 400);

        assert.equal(
          grantMock.mock.callCount(),
          0
        );
      }
    );

    // TEST 7

    await t.test(
      "Invalid grant cannot check account or hash password",
      async () => {
        grantValid = false;

        const res = await register();

        assert.equal(res.statusCode, 400);

        assert.equal(
          lookupMock.mock.callCount(),
          0
        );

        assert.equal(
          hashMock.mock.callCount(),
          0
        );

        assert.equal(
          createMock.mock.callCount(),
          0
        );
      }
    );

    // TEST 8

    await t.test(
      "Reject existing mobile after valid OTP",
      async () => {
        grantValid = true;

        existingUser = {
          phone: validBody.phone,
        };

        const res = await register();

        assert.equal(res.statusCode, 400);

        assert.equal(
          res.data.message,
          "Mobile number already registered"
        );

        assert.equal(
          createMock.mock.callCount(),
          0
        );

        existingUser = null;
      }
    );

    // TEST 9

    await t.test(
      "Allow valid verified registration",
      async () => {
        grantValid = true;

        const res = await register({
          name: "  ManChat User  ",
        });

        assert.equal(res.statusCode, 201);

        assert.equal(
          res.data.success,
          true
        );

        assert.equal(
          createdUser.name,
          "ManChat User"
        );

        assert.equal(
          createdUser.isPhoneVerified,
          true
        );

        assert.equal(
          createdUser.password,
          "mock-hashed-password"
        );

        assert.equal(
          hashMock.mock.calls[0].arguments[1],
          12
        );

        assert.equal(
          res.data.token,
          "mock-test-jwt"
        );
      }
    );

    // TEST 10

    await t.test(
      "Never expose password in response",
      async () => {
        grantValid = true;

        const res = await register();

        assert.equal(res.statusCode, 201);

        assert.equal(
          Object.hasOwn(
            res.data.user,
            "password"
          ),
          false
        );
      }
    );

    // TEST 11

    await t.test(
      "Reject verification grant replay",
      async () => {
        grantValid = false;

        const res = await register();

        assert.equal(res.statusCode, 400);
      }
    );

    // TEST 12

    await t.test(
      "Handle duplicate database key safely",
      async () => {
        grantValid = true;
        duplicateRace = true;

        const res = await register();

        assert.equal(res.statusCode, 400);

        assert.equal(
          res.data.message,
          "Mobile number already registered"
        );

        duplicateRace = false;
      }
    );
  }
);
