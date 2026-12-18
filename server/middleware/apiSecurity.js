'use strict';
const { createHash } = require('node:crypto');
const { createMongoLimiter, configuredStore } = require('../services/distributedRateLimit');
const deny = (res, status, message) => res.status(status).json({ success: false, message });
function retryDeny(res, status, message, seconds) {
  res.set('Retry-After', String(seconds));
  return res.status(status).json({ success: false, message, retryAfter: seconds });
}
function limiter({ limit, windowMs, key = r => r.ip, maxKeys = 20000, now = Date.now }) {
  const buckets = new Map();
  let sweep = 0;
  return (req, res, next) => {
    const t = now();
    if (t >= sweep) {
      for (const [k, v] of buckets) if (v.end <= t) buckets.delete(k);
      sweep = t + 60000;
    }
    const k = key(req);
    if (!k) return next();
    let v = buckets.get(k);
    if (!v || v.end <= t) {
      if (!v && buckets.size >= maxKeys) {
        return retryDeny(res, 503, 'Request limit service busy', 60);
      }
      v = { count: 0, end: t + windowMs };
      buckets.set(k, v);
    }
    if (v.count >= limit) {
      return retryDeny(res, 429, 'Too many requests. Try again later.', Math.max(1, Math.ceil((v.end - t) / 1000)));
    }
    v.count++;
    next();
  };
}
function safeBody(req, res, next) {
  const stack = [req.body, req.query];
  let count = 0;
  while (stack.length) {
    const obj = stack.pop();
    if (!obj || typeof obj !== 'object') continue;
    for (const k of Object.keys(obj)) {
      if (++count > 10000 || k.startsWith('$') || k.includes('.') || ['__proto__', 'constructor', 'prototype'].includes(k)) return deny(res, 400, 'Invalid request fields');
      stack.push(obj[k]);
    }
  }
  next();
}
function originGuard(origin) {
  return (req, res, next) => {
    const supplied = req.get('Origin');
    if (supplied && supplied !== origin) return deny(res, 403, 'Origin not allowed');
    next();
  };
}
function phoneKey(req) {
  const p = req.body?.phone;
  return typeof p === 'string' && /^\d{10}$/.test(p) ? createHash('sha256').update(p).digest('hex') : null;
}
function authBody(req, res, next) {
  if (!req.is('application/json') || !req.body || Array.isArray(req.body) || typeof req.body !== 'object') return deny(res, 400, 'JSON object required');
  if (typeof req.body.phone !== 'string' || !/^\d{10}$/.test(req.body.phone)) return deny(res, 400, 'Invalid phone');
  next();
}
function parserError(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err.type === 'entity.too.large') return deny(res, 413, 'Request body too large');
  if (err.type === 'entity.parse.failed') return deny(res, 400, 'Invalid JSON');
  next(err);
}
function install(app, origin) {
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
    res.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    res.set('Referrer-Policy', 'no-referrer');
    next();
  });
  app.use('/api', originGuard(origin), limiter({ limit: 600, windowMs: 60000 }));
}
function installAfterParsing(app, { env = process.env, store } = {}) {
  const persistent = store === undefined ? configuredStore(env) : store;
  app.use('/api', safeBody);
  for (const [route, ip, phone] of [
    ['/api/auth/login', 30, 10],
    ['/api/auth/register', 20, 5],
    ['/api/auth/reset-password', 20, 5],
    ['/api/otp/send-otp', 20, 5],
    ['/api/otp/verify-otp', 40, 10],
  ]) {
    const make = (scope, limit, key) => persistent
      ? createMongoLimiter({ store: persistent, scope, limit, windowMs: 900000, key })
      : limiter({ limit, windowMs: 900000, key });
    app.post(route, make(`${route}:ip`, ip, r => r.ip), authBody,
      make(`${route}:phone`, phone, phoneKey));
  }
}
module.exports = { limiter, safeBody, originGuard, phoneKey, authBody, parserError, install, installAfterParsing };
