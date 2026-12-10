"use strict";
const path = require("node:path");
process.chdir(path.resolve(__dirname, ".."));
require("dotenv").config({ quiet: true });
const mongoose = require("mongoose");
const connectDB = require("../config/db");
const {
  COLLECTION,
  INDEX,
  hasTTL,
} = require("../services/distributedRateLimit");
async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && args[0] !== "--apply"))
    throw Error("Usage: node scripts/initRateLimitIndex.cjs [--apply]");
  await connectDB();
  const db = mongoose.connection.db;
  if (!db) throw Error("Database unavailable");
  const c = db.collection(COLLECTION);
  if (args[0] === "--apply")
    await c.createIndex(
      { expiresAt: 1 },
      { name: INDEX, expireAfterSeconds: 0 },
    );
  const exists =
    (
      await db
        .listCollections({ name: COLLECTION }, { nameOnly: true })
        .toArray()
    ).length > 0;
  const ok = exists && hasTTL(await c.listIndexes().toArray());
  console.log(
    ok
      ? "RATE LIMIT TTL INDEX: READY"
      : "RATE LIMIT TTL INDEX: MISSING (run with --apply after reviewing)",
  );
  if (!ok) process.exitCode = 1;
}
main()
  .catch(() => {
    console.error(
      "RATE LIMIT INDEX CHECK FAILED (check database access or existing index configuration)",
    );
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
