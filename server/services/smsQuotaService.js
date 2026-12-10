'use strict';
const { isIP } = require('node:net');
const { configuredStore } = require('./distributedRateLimit');
const DAY = 86400000;
const unavailable = () => ({ allowed: false, status: 503, retryAfter: 60 });
function limit(env, name, fallback) {
  const v = env[name] ?? String(fallback);
  if (typeof v !== 'string' || !/^[1-9]\d{0,5}$/.test(v)) throw Error('Invalid SMS quota configuration');
  return Number(v);
}
function config(env) {
  const enabled = env.SMS_SEND_ENABLED ?? 'false';
  if (!['true','false'].includes(enabled)) throw Error('Invalid SMS switch');
  return { enabled: enabled === 'true', phone: limit(env,'SMS_DAILY_PHONE_LIMIT',5), ip: limit(env,'SMS_DAILY_IP_LIMIT',30), global: limit(env,'SMS_DAILY_GLOBAL_LIMIT',200) };
}
function normalizeIP(ip) {
  if (typeof ip !== 'string' || !isIP(ip)) throw Error('Invalid client IP');
  if (isIP(ip) === 4) return ip;
  const canonical = new URL(`http://[${ip}]/`).hostname.slice(1,-1);
  if (canonical.startsWith('::ffff:')) {
    const parts = canonical.slice(7).split(':');
    if (parts.length === 2) {
      const a = parseInt(parts[0],16), b = parseInt(parts[1],16);
      return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
    }
  }
  return canonical;
}
function createSmsQuota({ env = process.env, getStore, now = Date.now } = {}) {
  let cached;
  const store = getStore || (() => {
    // Never use memory for SMS spending limits, even in local development.
    if (!cached) cached = configuredStore({ ...env, MANCHAT_RATE_LIMIT_STORE:'mongo' });
    return cached;
  });
  return async function reserve({ phone, ip } = {}) {
    try {
      const cfg = config(env);
      if (!cfg.enabled) return unavailable();
      if (typeof phone !== 'string' || !/^[6-9]\d{9}$/.test(phone)) return unavailable();
      const address = normalizeIP(ip);
      const s = store();
      if (!s || typeof s.take !== 'function') return unavailable();
      const start = Math.floor(now()/DAY)*DAY, end = start+DAY;
      // Global last: only requests that pass the narrower limits spend global quota.
      // No compensation: partial reservations and uncertain provider sends count conservatively.
      for (const [scope,key,cap] of [
        ['sms-daily:phone',phone,cfg.phone],
        ['sms-daily:ip',address,cfg.ip],
        ['sms-daily:global','all',cfg.global],
      ]) {
        if (now() >= end || now() < start) return unavailable();
        const r = await s.take({ scope,key,limit:cap,windowMs:DAY });
        if (now() >= end || now() < start) return unavailable();
        if (typeof r?.allowed !== 'boolean' || !Number.isSafeInteger(r.retryAfter) || r.retryAfter < 1 || r.retryAfter > 86400) return unavailable();
        if (!r.allowed) return { allowed:false,status:429,retryAfter:r.retryAfter };
      }
      return { allowed:true };
    } catch { return unavailable(); }
  };
}
const reserveSmsQuota = createSmsQuota();
module.exports = { createSmsQuota, reserveSmsQuota, config, normalizeIP, DAY };
