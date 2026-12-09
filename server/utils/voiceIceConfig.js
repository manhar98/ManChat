const { createHmac } = require('node:crypto');

// TURN REST credentials: shared secret stays on the Node and TURN servers.
const buildVoiceIceConfig = (userId, env = process.env, now = Date.now()) => {
  const iceServers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];
  const urls = (env.TURN_URLS || '').split(',').map(x => x.trim()).filter(Boolean);
  const secret = env.TURN_SHARED_SECRET || '';
  const policy = (env.TURN_ICE_POLICY || 'all').trim();
  if (!['all', 'relay'].includes(policy)) throw new Error('Invalid TURN_ICE_POLICY');
  if (urls.length || secret || policy === 'relay') {
    if (!urls.length || secret.length < 32 || urls.length > 8 || urls.some(u => !/^turns?:[^\s]+$/i.test(u))) {
      throw new Error('TURN configuration incomplete or invalid');
    }
    if (!/^[a-f\d]{24}$/i.test(userId)) throw new Error('Invalid TURN user');
    const ttl = Number(env.TURN_TTL_SECONDS || 14400);
    if (!Number.isSafeInteger(ttl) || ttl < 600 || ttl > 86400) throw new Error('Invalid TURN_TTL_SECONDS');
    const username = `${Math.floor(now / 1000) + ttl}:${userId}`;
    const credential = createHmac('sha1', secret).update(username).digest('base64');
    iceServers.push({ urls, username, credential });
  }
  return { iceServers, iceTransportPolicy: policy };
};
module.exports = { buildVoiceIceConfig };
