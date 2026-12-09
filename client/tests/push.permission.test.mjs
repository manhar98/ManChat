import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeKey,supported} from '../src/utils/pushPermission.js';
import {createECDH} from 'node:crypto';
test('valid VAPID public key decodes',()=>{const e=createECDH('prime256v1');e.generateKeys();assert.deepEqual(Buffer.from(decodeKey(e.getPublicKey().toString('base64url'))),e.getPublicKey());});
test('invalid key rejected',()=>assert.throws(()=>decodeKey('bad')));
test('incorrect point prefix rejected',()=>assert.throws(()=>decodeKey(Buffer.alloc(65).toString('base64url'))));
test('unsupported environment returns false',()=>assert.equal(supported(),false));
