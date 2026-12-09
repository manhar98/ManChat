require('dotenv').config();
const dns = require('dns');
const mongoose = require('mongoose');

// Do not implicitly build or replace schema indexes in this script.
mongoose.set('autoIndex', false);
mongoose.set('autoCreate', false);
const Message = require('../models/Message');
const Group = require('../models/Group');
const GroupMessage = require('../models/GroupMessage');
const Status = require('../models/Status');
const User = require('../models/User');

const plan = [
  [Message, { sender: 1, receiver: 1, createdAt: -1 }, 'Conversation history / outgoing contacts'],
  [Message, { receiver: 1, sender: 1, createdAt: -1 }, 'Incoming contacts / seen messages'],
  [Message, { sender: 1, createdAt: -1, _id: -1 }, 'Recent chats: sent messages'],
  [Message, { receiver: 1, createdAt: -1, _id: -1 }, 'Recent chats: received messages'],
  [Group, { 'members.user': 1, updatedAt: -1 }, 'My groups'],
  [GroupMessage, { group: 1, createdAt: -1, _id: -1 }, 'Group history'],
  [Status, { user: 1, createdAt: -1 }, 'Status feed / my statuses'],
  [Status, { expiresAt: 1, isDeleted: 1 }, 'Expired status lookup'],
  [Status, { isDeleted: 1, updatedAt: 1, _id: 1 }, 'Manually deleted status cleanup'],
  [User, { 'blockedUsers.user': 1 }, 'Reverse blocked contact lookup'],
];

function covers(index, keys) {
  // Exclude indexes that do not cover every document or are unavailable to the planner.
  if (index.sparse || index.partialFilterExpression || index.hidden ||
      index.expireAfterSeconds !== undefined || index.collation) return false;
  const actual = Object.entries(index.key || {});
  const wanted = Object.entries(keys);
  return actual.length >= wanted.length && wanted.every(([key, direction], i) =>
    actual[i][0] === key && actual[i][1] === direction);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--apply')) throw new Error('Usage: node scripts/optimizeIndexes.js [--apply]');
  const apply = args.includes('--apply');
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is missing in server/.env');
  dns.setServers(['8.8.8.8', '8.8.4.4']);
  await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 15000 });
  console.log('Database:', mongoose.connection.name);
  console.log(apply ? 'APPLY MODE' : 'PREVIEW ONLY - no indexes will be created');
  const inventory = new Map();
  let existing = 0, missing = 0, created = 0, failed = 0;
  for (const [model, keys, purpose] of plan) {
    const collection = model.collection.name;
    if (!inventory.has(collection)) {
      let indexes;
      try { indexes = await model.collection.indexes(); }
      catch (error) {
        if (error.code !== 26) throw error; // NamespaceNotFound: collection does not exist yet.
        indexes = [];
      }
      inventory.set(collection, indexes);
      console.log('\n' + collection + ' existing indexes:', indexes.map(i => i.name).join(', ') || '(none)');
    }
    const indexes = inventory.get(collection);
    const match = indexes.find(index => covers(index, keys));
    if (match) { existing++; console.log('SKIP:', purpose, '-', match.name); continue; }
    if (!apply) { missing++; console.log('MISSING:', collection, JSON.stringify(keys), '-', purpose); continue; }
    try {
      // No dropIndexes, syncIndexes, TTL indexes, or document deletion.
      const name = await model.collection.createIndex(keys);
      const refreshed = await model.collection.indexes();
      inventory.set(collection, refreshed);
      created++;
      console.log('READY:', collection, name);
    } catch (error) {
      failed++;
      console.error('FAILED:', collection, JSON.stringify(keys), error.codeName || error.code || 'index error');
    }
  }
  console.log('\nSummary:', { existing, missing, created, failed });
  if (failed) process.exitCode = 1;
  if (!apply && missing) console.log('To create missing indexes: node scripts/optimizeIndexes.js --apply');
}

main().catch(error => {
  // Do not print connection URLs or credentials.
  console.error('Index script failed:', error.codeName || error.name || 'Error');
  if (!process.env.MONGO_URI) console.error('Check MONGO_URI in server/.env');
  process.exitCode = 1;
}).finally(async () => {
  await mongoose.disconnect();
});
