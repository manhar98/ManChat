
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");

const {
  validSecret,
  issueToken,
  verifyToken,
  allowed,
  bearer,
} = require("../utils/sessionSecurity");

// TEST DATA ONLY

const SECRET = "test-secret-only-" + "a".repeat(64);
const OTHER_SECRET = "test-secret-only-" + "b".repeat(64);

const USER = {
  _id: "507f1f77bcf86cd799439011",
  sessionVersion: 3,
  isPhoneVerified: true,
  isBlocked: false,
};

function createToken(
  overrides = {},
  algorithm = "HS256"
) {
  const now = Math.floor(Date.now() / 1000);

  return jwt.sign(
    {
      id: USER._id,
      sv: USER.sessionVersion,
      iss: "manchat",
      aud: "manchat-client",
      iat: now,
      exp: now + 3600,
      ...overrides,
    },
    SECRET,
    { algorithm }
  );
}

// TEST 1 — JWT SECRET SECURITY

test("Reject weak JWT secret", () => {
  assert.throws(() => validSecret("short"));

  assert.equal(
    validSecret(SECRET),
    SECRET
  );
});

// TEST 2 — VALID JWT

test("Valid JWT contains correct session claims", () => {
  const token = issueToken(USER, jwt, SECRET);

  const claims = verifyToken(
    token,
    jwt,
    SECRET
  );

  assert.equal(claims.id, USER._id);
  assert.equal(claims.sv, 3);
  assert.equal(claims.iss, "manchat");
  assert.equal(claims.aud, "manchat-client");

  assert.equal(
    claims.exp - claims.iat,
    86400
  );
});

// TEST 3 — WRONG SECRET

test("Reject JWT signed using wrong secret", () => {
  const token = issueToken(
    USER,
    jwt,
    OTHER_SECRET
  );

  assert.throws(() =>
    verifyToken(token, jwt, SECRET)
  );
});

// TEST 4 — TAMPERED TOKEN

test("Reject modified JWT signature", () => {
  const token = issueToken(USER, jwt, SECRET);

  const [header, payload, signature] =
    token.split(".");

  const modifiedSignature =
    (signature[0] === "A" ? "B" : "A") +
    signature.slice(1);

  const modifiedToken =
    `${header}.${payload}.${modifiedSignature}`;

  assert.throws(() =>
    verifyToken(modifiedToken, jwt, SECRET)
  );
});

// TEST 5 — ALGORITHM SECURITY

test("Reject unexpected JWT algorithm", () => {
  const token = createToken({}, "HS384");

  assert.throws(() =>
    verifyToken(token, jwt, SECRET)
  );
});

// TEST 6 — ISSUER AND AUDIENCE

test("Reject incorrect issuer and audience", () => {
  const tokens = [
    createToken({ iss: "unknown-server" }),
    createToken({ aud: "unknown-client" }),
  ];

  for (const token of tokens) {
    assert.throws(() =>
      verifyToken(token, jwt, SECRET)
    );
  }
});

// TEST 7 — EXPIRED JWT

test("Reject expired JWT", () => {
  const now = Math.floor(Date.now() / 1000);

  const token = createToken({
    iat: now - 3600,
    exp: now - 60,
  });

  assert.throws(() =>
    verifyToken(token, jwt, SECRET)
  );
});

// TEST 8 — FUTURE JWT

test("Reject future issued JWT", () => {
  const now = Math.floor(Date.now() / 1000);

  const token = createToken({
    iat: now + 600,
    exp: now + 3600,
  });

  assert.throws(() =>
    verifyToken(token, jwt, SECRET)
  );
});

// TEST 9 — MAXIMUM TOKEN LIFETIME

test("Reject JWT lifetime over 24 hours", () => {
  const now = Math.floor(Date.now() / 1000);

  const token = createToken({
    iat: now,
    exp: now + 172800,
  });

  assert.throws(() =>
    verifyToken(token, jwt, SECRET)
  );
});

// TEST 10 — INVALID CLAIMS

test("Reject invalid user and session claims", () => {
  const tokens = [
    createToken({ id: "invalid-id" }),
    createToken({ sv: -1 }),
    createToken({ sv: "3" }),
    createToken({ sv: 1.5 }),
    createToken({ sv: undefined }),
  ];

  for (const token of tokens) {
    assert.throws(() =>
      verifyToken(token, jwt, SECRET)
    );
  }
});

// TEST 11 — SESSION REVOCATION

test("Old JWT rejected after session version change", () => {
  const token = issueToken(USER, jwt, SECRET);

  const claims = verifyToken(
    token,
    jwt,
    SECRET
  );

  assert.equal(
    allowed(USER, claims),
    true
  );

  const updatedUser = {
    ...USER,
    sessionVersion: 4,
  };

  assert.equal(
    allowed(updatedUser, claims),
    false
  );

  const newToken = issueToken(
    updatedUser,
    jwt,
    SECRET
  );

  const newClaims = verifyToken(
    newToken,
    jwt,
    SECRET
  );

  assert.equal(
    allowed(updatedUser, newClaims),
    true
  );
});

// TEST 12 — ACCOUNT PROTECTION

test("Reject blocked or unverified account", () => {
  const claims = verifyToken(
    issueToken(USER, jwt, SECRET),
    jwt,
    SECRET
  );

  assert.equal(
    allowed({
      ...USER,
      isBlocked: true,
    }, claims),
    false
  );

  assert.equal(
    allowed({
      ...USER,
      isPhoneVerified: false,
    }, claims),
    false
  );

  assert.equal(
    allowed(null, claims),
    false
  );

  assert.equal(
    allowed({
      ...USER,
      _id: "507f1f77bcf86cd799439012",
    }, claims),
    false
  );
});

// TEST 13 — AUTHORIZATION HEADER

test("Reject malformed authorization header", () => {
  const token = issueToken(USER, jwt, SECRET);

  assert.equal(
    bearer(`Bearer ${token}`),
    token
  );

  for (const header of [
    undefined,
    null,
    "",
    "Bearer",
    "Bearer ",
    "Bearer token extra",
    "Basic token",
  ]) {
    assert.throws(() => bearer(header));
  }
});

// TEST 14 — LEGACY ACCOUNT

test("Support legacy account without session version", () => {
  const legacyUser = {
    ...USER,
  };

  delete legacyUser.sessionVersion;

  const token = issueToken(
    legacyUser,
    jwt,
    SECRET
  );

  const claims = verifyToken(
    token,
    jwt,
    SECRET
  );

  assert.equal(claims.sv, 0);

  assert.equal(
    allowed(legacyUser, claims),
    true
  );
});
