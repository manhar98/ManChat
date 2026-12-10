'use strict';
const { createHmac } = require('node:crypto');
const COLLECTION = 'authratelimits';
const INDEX = 'auth_rate_expiry_ttl';
const TTL_GRACE_MS = 60000;
function hasTTL(indexes) {
  return indexes.some(i => i.expireAfterSeconds === 0 && Object.keys(i.key || {}).length === 1 && i.key.expiresAt === 1 && !i.partialFilterExpression && !i.sparse);
}
function keySecret(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/i.test(value)) throw Error('RATE_LIMIT_KEY_SECRET must contain 64 hex characters');
  return Buffer.from(value, 'hex');
}
function createStore({ getCollection, secret, now = Date.now }) {
  const hmacKey = keySecret(secret);
  let ready;
  async function collection() {
    const c = getCollection();
    if (!ready) {
      ready = Promise.resolve().then(async () => {
        if (!hasTTL(await c.listIndexes().toArray())) throw Error('Rate limit TTL index missing');
      }).catch(e => { ready = undefined; throw e; });
    }
    await ready;
    return c;
  }
  async function take({ scope, key, limit, windowMs }) {
    if (typeof scope !== 'string' || !scope || typeof key !== 'string' || !key || key.length > 1024 || !Number.isSafeInteger(limit) || limit < 1 || limit > 1000000 || !Number.isSafeInteger(windowMs) || windowMs < 1000 || windowMs > 86400000) throw Error('Invalid rate limit configuration');
    const t = now();
    const start = Math.floor(t / windowMs) * windowMs;
    const end = start + windowMs;
    const id = createHmac('sha256', hmacKey).update(JSON.stringify([scope, key, windowMs, start])).digest('hex');
    const c = await collection();
    // A single atomic document update, bounded counter even under repeated denials.
    const update = [{ $set: {
      count: { $min: [{ $add: [{ $ifNull: ['$count', 0] }, 1] }, limit + 1] },
      expiresAt: new Date(end + TTL_GRACE_MS),
    } }];
    const opts = { upsert: true, returnDocument: 'after', includeResultMetadata: false, maxTimeMS: 3000, writeConcern: { w: 'majority', wtimeout: 3000 } };
    let row;
    // A competing first insert may cause E11000. Retry only that known case.
    for (let i = 0; i < 3; i++) {
      try { row = await c.findOneAndUpdate({ _id: id }, update, opts); break; }
      catch (e) { if (e?.code !== 11000 || i === 2) throw e; }
    }
    if (!row || !Number.isSafeInteger(row.count) || row.count < 1 || row.count > limit + 1) throw Error('Invalid rate limit result');
    // A delayed DB write must not authorize work using an expired window.
    if (now() >= end) throw Error('Rate limit window changed; retry');
    return { allowed: row.count <= limit, retryAfter: Math.max(1, Math.ceil((end - now()) / 1000)) };
  }
  return { take };
}
function configuredStore(env = process.env) {
  const mode = env.MANCHAT_RATE_LIMIT_STORE || (env.NODE_ENV === 'production' ? 'mongo' : 'memory');
  if (mode !== 'memory' && mode !== 'mongo') throw Error('Invalid MANCHAT_RATE_LIMIT_STORE');
  if (mode === 'memory') {
    if (env.NODE_ENV === 'production') throw Error('Production requires Mongo rate limits');
    return null;
  }
  return createStore({ secret: env.RATE_LIMIT_KEY_SECRET, getCollection() {
    const mongoose = require('mongoose');
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) throw Error('Rate limit database unavailable');
    return mongoose.connection.db.collection(COLLECTION);
  } });
}
function createMongoLimiter({ store, scope, limit, windowMs, key }) {
  return async (req, res, next) => {
    let result;
    try {
      const k = key(req);
      if (!k) throw Error('Rate limit key unavailable');
      result = await store.take({ scope, key: k, limit, windowMs });
      if (typeof result?.allowed !== 'boolean' || !Number.isSafeInteger(result.retryAfter) || result.retryAfter < 1) throw Error('Invalid rate limit result');
    } catch {
      res.set('Retry-After', '5');
      return res.status(503).json({ success: false, message: 'Request limit service unavailable', retryAfter: 5 });
    }
    if (!result.allowed) {
      res.set('Retry-After', String(result.retryAfter));
      return res.status(429).json({ success: false, message: 'Too many requests. Try again later.', retryAfter: result.retryAfter });
    }
    return next();
  };
}
module.exports = { COLLECTION, INDEX, hasTTL, createStore, configuredStore, createMongoLimiter };
