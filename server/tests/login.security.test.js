
const test = require("node:test");
const assert = require("node:assert/strict");

const bcrypt = require("bcryptjs");

const User = require("../models/User");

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
  "ManChat Advanced Login Security",
  async (t) => {

    const phone = "6000000001";
    const password = "ManChatTest@12345";

    const validUser = {
      _id: "507f1f77bcf86cd799439011",
      name: "ManChat User",
      phone,
      password: "mock-password-hash",
      isPhoneVerified: true,
      isBlocked: false,
      sessionVersion: 0,
    };

    let currentUser = null;
    let correctPassword = false;
    let databaseFailure = false;

    const realCompare = bcrypt.compare.bind(bcrypt);

    t.mock.method(
      sessionSecurity,
      "validSecret",
      () => true
    );

    const tokenMock = t.mock.method(
      sessionSecurity,
      "issueToken",
      () => "mock-test-jwt"
    );

    const lookupMock = t.mock.method(
      User,
      "findOne",
      async () => {
        if (databaseFailure) {
          throw new Error("Private database error");
        }

        return currentUser;
      }
    );

    const compareMock = t.mock.method(
      bcrypt,
      "compare",
      async () => correctPassword
    );

    const {
      loginUser,
    } = require("../controllers/authController");

    async function login(overrides = {}) {
      const res = createResponse();

      await loginUser(
        {
          body: {
            phone,
            password,
            ...overrides,
          },
        },
        res
      );

      return res;
    }

    // TEST 1 — INVALID MOBILE

    await t.test(
      "Reject invalid mobile number",
      async () => {
        const res = await login({
          phone: "123",
        });

        assert.equal(res.statusCode, 400);

        assert.equal(
          lookupMock.mock.callCount(),
          0
        );
      }
    );

    // TEST 2 — EMPTY PASSWORD

    await t.test(
      "Reject empty password",
      async () => {
        const res = await login({
          password: "",
        });

        assert.equal(res.statusCode, 400);
      }
    );

    // TEST 3 — PASSWORD BYTE LIMIT

    await t.test(
      "Reject password over 72 UTF-8 bytes",
      async () => {
        const res = await login({
          password: "😀".repeat(30),
        });

        assert.equal(res.statusCode, 400);

        assert.equal(
          lookupMock.mock.callCount(),
          0
        );
      }
    );

    // TEST 4 — ACCOUNT NOT FOUND

    await t.test(
      "Unknown account uses dummy bcrypt hash",
      async () => {
        currentUser = null;
        correctPassword = false;

        const before =
          compareMock.mock.callCount();

        const res = await login();

        assert.equal(res.statusCode, 401);

        assert.equal(
          res.data.message,
          "Invalid phone number or password"
        );

        assert.equal(
          compareMock.mock.callCount(),
          before + 1
        );

        const hash =
          compareMock.mock.calls[before]
            .arguments[1];

        assert.match(
          hash,
          /^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/
        );

        assert.equal(
          await realCompare(password, hash),
          false
        );
      }
    );

    // TEST 5 — INCORRECT PASSWORD

    await t.test(
      "Wrong password returns generic response",
      async () => {
        currentUser = { ...validUser };
        correctPassword = false;

        const res = await login();

        assert.equal(res.statusCode, 401);

        assert.equal(
          res.data.message,
          "Invalid phone number or password"
        );
      }
    );

    // TEST 6 — UNVERIFIED ACCOUNT

    await t.test(
      "Reject unverified account",
      async () => {
        currentUser = {
          ...validUser,
          isPhoneVerified: false,
        };

        correctPassword = true;

        const res = await login();

        assert.equal(res.statusCode, 403);

        assert.equal(
          tokenMock.mock.callCount(),
          0
        );
      }
    );

    // TEST 7 — BLOCKED ACCOUNT

    await t.test(
      "Reject blocked account",
      async () => {
        currentUser = {
          ...validUser,
          isBlocked: true,
        };

        correctPassword = true;

        const res = await login();

        assert.equal(res.statusCode, 403);

        assert.equal(
          tokenMock.mock.callCount(),
          0
        );
      }
    );

    // TEST 8 — VALID LOGIN

    await t.test(
      "Allow valid verified login",
      async () => {
        currentUser = { ...validUser };
        correctPassword = true;

        const res = await login();

        assert.equal(res.statusCode, 200);

        assert.equal(
          res.data.success,
          true
        );

        assert.equal(
          res.data.token,
          "mock-test-jwt"
        );

        assert.equal(
          res.data.user.phone,
          phone
        );

        assert.equal(
          tokenMock.mock.callCount(),
          1
        );
      }
    );

    // TEST 9 — PASSWORD PRIVACY

    await t.test(
      "Never expose password or hash",
      async () => {
        currentUser = { ...validUser };
        correctPassword = true;

        const res = await login();

        assert.equal(res.statusCode, 200);

        assert.equal(
          Object.hasOwn(
            res.data.user,
            "password"
          ),
          false
        );

        assert.equal(
          JSON.stringify(res.data)
            .includes(validUser.password),
          false
        );
      }
    );

    // TEST 10 — DATABASE FAILURE

    await t.test(
      "Never expose internal database errors",
      async () => {
        databaseFailure = true;

        const res = await login();

        assert.equal(res.statusCode, 500);

        assert.equal(
          res.data.message,
          "Authentication service failed"
        );

        databaseFailure = false;
      }
    );
  }
);
