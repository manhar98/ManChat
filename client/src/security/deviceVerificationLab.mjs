// Local educational trust registry; not a live authentication protocol.
import { verifyDirectoryCandidate } from './messageDecryptionLab.mjs';
const idPattern = /^[A-Za-z0-9_-]{1,128}$/;
function validateId(id) { if(typeof id !== 'string' || !idPattern.test(id)) throw new TypeError('Invalid identifier'); }
export function createDeviceTrustLab(crypto = globalThis.crypto) {
  const accounts = new Map();
  function records(accountId) { validateId(accountId); if(!accounts.has(accountId)) accounts.set(accountId,new Map()); return accounts.get(accountId); }
  return Object.freeze({
    async verify(accountId, deviceId, publicKey, independentFingerprint) {
      validateId(deviceId); const list=records(accountId);
      const prior=list.get(deviceId);
      if(prior?.status==='revoked') return {ok:false,code:'DEVICE_REVOKED'};
      const result=await verifyDirectoryCandidate(publicKey,independentFingerprint,crypto);
      if(!result.ok) return result;
      // Re-read after asynchronous verification to prevent revocation races.
      const current=list.get(deviceId);
      if(current?.status==='revoked') return {ok:false,code:'DEVICE_REVOKED'};
      if(current && current.fingerprint!==result.fingerprint) return {ok:false,code:'KEY_CHANGED'};
      if(!current && list.size>=100) return {ok:false,code:'DEVICE_LIMIT'};
      list.set(deviceId,Object.freeze({deviceId,fingerprint:result.fingerprint,status:'verified'}));
      return {ok:true,fingerprint:result.fingerprint};
    },
    async check(accountId, deviceId, publicKey) {
      validateId(deviceId); const list=records(accountId); const record=list.get(deviceId);
      if(!record) return {ok:false,code:'UNTRUSTED_DEVICE'};
      if(record.status==='revoked') return {ok:false,code:'DEVICE_REVOKED'};
      const result=await verifyDirectoryCandidate(publicKey,record.fingerprint,crypto);
      if(list.get(deviceId)!==record) return {ok:false,code:'TRUST_CHANGED'};
      return result.ok?result:{ok:false,code:result.code==='KEY_MISMATCH'?'KEY_CHANGED':result.code};
    },
    revoke(accountId,deviceId) {
      validateId(deviceId); const list=records(accountId); const record=list.get(deviceId);
      if(!record && list.size>=100) throw new Error('Device limit');
      list.set(deviceId,Object.freeze({deviceId,fingerprint:record?.fingerprint??null,status:'revoked'}));
    },
    list(accountId) { return Array.from(records(accountId).values(),record=>({...record})); }
  });
}
