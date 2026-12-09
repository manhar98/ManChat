
"use strict";

const { randomBytes } = require("node:crypto");

const pending = new Set();

async function provision({
  account,
  password,
  Mapping,
  admin,
  assertActive,
  serverName = "manchat.test",
}) {
  const key = String(account);

  if (!/^[a-f0-9]{24}$/i.test(key)) {
    throw Error("Invalid account");
  }

  if (
    typeof password !== "string" ||
    password.length < 12 ||
    Buffer.byteLength(password, "utf8") > 72 ||
    password.includes("\0")
  ) {
    throw Error(
      "Choose a Matrix password of 12 characters or more, at most 72 UTF-8 bytes"
    );
  }

  if (!/^[a-zA-Z0-9.-]+(?::[0-9]+)?$/.test(serverName)) {
    throw Error("Invalid homeserver");
  }

  if (pending.has(key)) {
    throw Error("Provisioning already running");
  }

  pending.add(key);

  let id;
  let created = false;

  try {
    await assertActive();

    const existing = await Mapping.findOne({
      account,
    }).lean();

    if (existing) {
      return {
        matrixUserId: existing.matrixUserId,
        created: false,
      };
    }

    id =
      "@mc_" +
      randomBytes(24).toString("hex") +
      ":" +
      serverName;

    await admin.createOrdinary(id, password);

    created = true;

    await assertActive();

    await Mapping.create({
      account,
      matrixUserId: id,
    });

    await assertActive();

    return {
      matrixUserId: id,
      created: true,
    };
  } catch (e) {
    if (created) {
      try {
        await admin.suspend(id, true);
      } catch {
        throw Error(
          "Provisioning failed; administrator reconciliation required"
        );
      }
    }

    throw e;
  } finally {
    pending.delete(key);
  }
}

module.exports = { provision };
