'use strict';
const path = require('node:path');
const dns = require('node:dns');
process.chdir(path.resolve(__dirname, '..'));
require('dotenv').config({ quiet: true });
const { mongo: { MongoClient } } = require('mongoose');
const { checkOtpIndexes } = require('../services/otpDatabaseHealth');

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--google-dns')) {
    console.error('Usage: node scripts/checkOtpIndexes.cjs [--google-dns]');
    process.exitCode = 1;
    return;
  }
  if (args[0] === '--google-dns') dns.setServers(['8.8.8.8', '8.8.4.4']);
  const useGoogleDNS =
  args[0] === "--google-dns" ||
  (
    process.env.MONGO_GOOGLE_DNS === "true" &&
    process.env.NODE_ENV !== "production"
  );

if (useGoogleDNS) {
  dns.setServers([
    "8.8.8.8",
    "8.8.4.4",
  ]);

  console.log("MongoDB Google DNS Enabled");
}
  if (!process.env.MONGO_URI) throw Error('Missing database configuration');
  // Use the driver directly: importing models or Mongoose connectDB could
  // trigger automatic index creation. This is strictly a metadata audit.
  const client = new MongoClient(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000,
    maxPoolSize: 2, minPoolSize: 0,
  });
  try {
    await client.connect();
    const results = await checkOtpIndexes(client.db());
    for (const r of results) console.log(`${r.collection} | ${r.label}: ${r.status}`);
    const ready = results.every(r => r.status === 'READY');
    console.log(ready ? 'OTP DATABASE INDEX HEALTH: READY' : 'OTP DATABASE INDEX HEALTH: REVIEW REQUIRED');
    if (!ready) process.exitCode = 1;
  } finally { await client.close(); }
}
main().catch(() => {
  console.error('OTP DATABASE INDEX HEALTH: CHECK FAILED (check DNS, database connection and metadata permissions)');
  process.exitCode = 1;
});
