'use strict';
// Pure validation: no network calls, no secret values in errors.
function invalid(name) { throw new Error(`Invalid or missing configuration: ${name}`); }
function required(env, name) {
  const v = env[name];
  if (typeof v !== 'string' || !v.trim() || v !== v.trim()) invalid(name);
  return v;
}
function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const rawPort = env.PORT ?? '5000';
  if (!/^[1-9]\d{0,4}$/.test(rawPort) || Number(rawPort) > 65535) invalid('PORT');
  const rawProxy = env.MANCHAT_TRUST_PROXY ?? (production ? undefined : '0');
  if (typeof rawProxy !== 'string' || !/^[0-5]$/.test(rawProxy)) invalid('MANCHAT_TRUST_PROXY');
  const origin = env.CLIENT_URL || (production ? '' : 'http://localhost:5173');
  let url;
  try { url = new URL(origin); } catch { invalid('CLIENT_URL'); }
  if (origin !== url.origin || !['https:', 'http:'].includes(url.protocol) || (production && url.protocol !== 'https:')) invalid('CLIENT_URL');
  if (production) {
    if (!/^mongodb(?:\+srv)?:\/\//.test(required(env,'MONGO_URI'))) invalid('MONGO_URI');
    if (Buffer.byteLength(required(env,'JWT_SECRET')) < 32) invalid('JWT_SECRET');
    if (!/^[a-f0-9]{64}$/i.test(required(env,'RATE_LIMIT_KEY_SECRET'))) invalid('RATE_LIMIT_KEY_SECRET');
    if (env.MANCHAT_RATE_LIMIT_STORE !== undefined && env.MANCHAT_RATE_LIMIT_STORE !== 'mongo') invalid('MANCHAT_RATE_LIMIT_STORE');
    if (env.MONGO_GOOGLE_DNS !== undefined && env.MONGO_GOOGLE_DNS !== 'false') invalid('MONGO_GOOGLE_DNS');
    if (!['true','false'].includes(env.SMS_SEND_ENABLED)) invalid('SMS_SEND_ENABLED');
    for (const name of ['SMS_DAILY_PHONE_LIMIT','SMS_DAILY_IP_LIMIT','SMS_DAILY_GLOBAL_LIMIT']) {
      if (!/^[1-9]\d{0,5}$/.test(required(env,name))) invalid(name);
    }
    if (env.SMS_SEND_ENABLED === 'true') {
      for (const name of ['MSG91_AUTH_KEY','MSG91_WIDGET_ID','MSG91_WIDGET_TOKEN']) required(env,name);
    }
    for (const name of ['CLOUDINARY_CLOUD_NAME','CLOUDINARY_API_KEY','CLOUDINARY_API_SECRET']) required(env,name);
  }
  return Object.freeze({ production, port: Number(rawPort), origin, trustProxy: rawProxy === '0' ? false : Number(rawProxy) });
}
module.exports = { loadConfig };
