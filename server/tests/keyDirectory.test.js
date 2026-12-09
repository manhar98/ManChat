const test=require('node:test');const assert=require('node:assert/strict');const {generateKeyPairSync}=require('node:crypto');const {normalizeKey}=require('../services/keyDirectory');
const {publicKey,privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});const key=publicKey.export({format:'jwk'});
test('valid public key and stable fingerprint',()=>{assert.equal(normalizeKey(key).fingerprint,normalizeKey({...key}).fingerprint);assert.equal(normalizeKey(key).fingerprint.length,43);});
test('reject private keys',()=>assert.throws(()=>normalizeKey(privateKey.export({format:'jwk'}))));
test('reject malformed points',()=>assert.throws(()=>normalizeKey({...key,x:'A'.repeat(43),y:'A'.repeat(43)})));
test('reject wrong curve and extra fields',()=>{assert.throws(()=>normalizeKey({...key,crv:'P-384'}));assert.throws(()=>normalizeKey({...key,foo:'x'}));});
