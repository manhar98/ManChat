// Educational foundation only. Never use this as a live messaging protocol.
import { decryptLabMessage } from './messageEncryptionLab.mjs';
const encoder = new TextEncoder();
const coordinate = /^[A-Za-z0-9_-]{43}$/;
function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function fingerprintDirectoryKey(key, crypto = globalThis.crypto) {
  if (!key || typeof key !== 'object' || Object.keys(key).sort().join(',') !== 'crv,kty,x,y' || key.kty !== 'EC' || key.crv !== 'P-256') throw new Error('Invalid public key');
  for (const field of ['x','y']) {
    const value = key[field];
    if (typeof value !== 'string' || !coordinate.test(value)) throw new Error('Invalid coordinate');
    const bytes = Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')+'='), c => c.charCodeAt(0));
    if (bytes.length !== 32 || base64url(bytes) !== value) throw new Error('Invalid coordinate');
  }
  const canonical = {crv:key.crv,kty:key.kty,x:key.x,y:key.y};
  await crypto.subtle.importKey('jwk', canonical, {name:'ECDH',namedCurve:'P-256'}, false, []);
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify(canonical)))));
}
// expectedFingerprint must be obtained independently from the intended recipient,
// not from the same server response. No automatic trust or key replacement.
export async function verifyDirectoryCandidate(key, expectedFingerprint, crypto = globalThis.crypto) {
  if (typeof expectedFingerprint !== 'string' || !coordinate.test(expectedFingerprint)) return {ok:false,code:'VERIFICATION_REQUIRED'};
  try {
    const actual = await fingerprintDirectoryKey(key, crypto);
    return actual === expectedFingerprint ? {ok:true,fingerprint:actual} : {ok:false,code:'KEY_MISMATCH'};
  } catch { return {ok:false,code:'INVALID_KEY'}; }
}
// Only decrypt local Step 3 test envelopes. Never fall back to plaintext.
export async function readLabMessage(key, envelope, crypto = globalThis.crypto) {
  try { return {ok:true,text:await decryptLabMessage(key,envelope,crypto)}; }
  catch { return {ok:false,code:'DECRYPTION_FAILED'}; }
}
