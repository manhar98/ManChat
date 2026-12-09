// Educational, local simulation only. Not an authenticated group protocol.
import { createLabKey } from './messageEncryptionLab.mjs';
const enc = new TextEncoder(), dec = new TextDecoder('utf-8',{fatal:true});
const validId = x => typeof x === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(x);
function roster(members) {
  if (!Array.isArray(members) || !members.length || members.length > 100 || !members.every(validId) || new Set(members).size !== members.length) throw new Error('Invalid roster');
  return new Set(members);
}
export async function createGroupLab(groupId, members, crypto = globalThis.crypto) {
  if (!validId(groupId)) throw new Error('Invalid group');
  let users = roster(members), epoch = 1, key = await createLabKey(crypto), rotating = false;
  function check(member) { if (rotating || !users.has(member)) throw new Error('Group access denied'); }
  const aad = (version, sender) => enc.encode(JSON.stringify(['manchat-group-lab-v1',groupId,version,sender]));
  return Object.freeze({
    get epoch() { return epoch; },
    // Simulated distribution: returns the same non-extractable key to current members locally.
    keyFor(member) { check(member); return key; },
    async rotate(members) {
      const next = roster(members);
      if (rotating) throw new Error('Rotation in progress');
      rotating = true;
      try { const fresh = await createLabKey(crypto); users = next; key = fresh; epoch++; return epoch; }
      finally { rotating = false; }
    },
    async encrypt(sender, message) {
      check(sender);
      if (typeof message !== 'string' || message.length > 65536) throw new Error('Invalid message');
      const bytes = enc.encode(message);
      if (bytes.length > 65536 || dec.decode(bytes) !== message) throw new Error('Invalid message');
      const version = epoch, active = key, iv = crypto.getRandomValues(new Uint8Array(12));
      const ciphertext = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(version,sender),tagLength:128},active,bytes));
      if (rotating || epoch !== version) throw new Error('Group changed during encryption');
      return {groupId,epoch:version,sender,iv,ciphertext};
    },
    async decrypt(member, envelope) {
      check(member);
      if (!envelope || envelope.groupId !== groupId || envelope.epoch !== epoch || !users.has(envelope.sender) || !(envelope.iv instanceof Uint8Array) || envelope.iv.length !== 12 || !(envelope.ciphertext instanceof Uint8Array) || envelope.ciphertext.length < 16 || envelope.ciphertext.length > 65552) throw new Error('Invalid group envelope');
      const version = epoch;
      const result = await crypto.subtle.decrypt({name:'AES-GCM',iv:envelope.iv,additionalData:aad(version,envelope.sender),tagLength:128},key,envelope.ciphertext);
      if (rotating || epoch !== version) throw new Error('Group changed during decryption');
      return dec.decode(result);
    }
  });
}
