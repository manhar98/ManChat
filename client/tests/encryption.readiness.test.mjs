import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {accountKey,checkDeviceKey,checkLocalDevice} from '../src/security/deviceKey.mjs';
const a='a'.repeat(24),b='b'.repeat(24);
function store(){const rows=new Map();return {rows,async get(id){return rows.get(id)},async add(id,value){if(rows.has(id))throw Object.assign(new Error(),{name:'ConstraintError'});rows.set(id,value)}}}
const check=(accountId,s)=>checkDeviceKey({accountId,crypto:webcrypto,store:s});
test('validates account scope',()=>{assert.equal(accountKey(a.toUpperCase()),a);assert.throws(()=>accountKey('../'));});
test('generates nonextractable local diagnostic key and verifies signature',async()=>{const s=store();assert.deepEqual(await check(a,s),{ready:true});assert.equal(s.rows.get(a).privateKey.extractable,false);await assert.rejects(webcrypto.subtle.exportKey('pkcs8',s.rows.get(a).privateKey));});
test('reuses persisted key and isolates accounts',async()=>{const s=store();await check(a,s);const original=s.rows.get(a);await check(a,s);await check(b,s);assert.equal(s.rows.get(a),original);assert.notEqual(s.rows.get(b).privateKey,original.privateKey);});
test('concurrent calls keep one key per account',async()=>{const s=store();await Promise.all([check(a,s),check(a,s)]);assert.equal(s.rows.size,1);});
test('storage failure does not fall back to memory or replace invalid keys',async()=>{const s=store();s.rows.set(a,{bad:true});await assert.rejects(check(a,s),/invalid/);assert.deepEqual(s.rows.get(a),{bad:true});await assert.rejects(check(a,{get:async()=>undefined,add:async()=>{throw Error('denied')}}),/denied/);});
test('insecure context rejected',async()=>{await assert.rejects(checkLocalDevice(a,{isSecureContext:false}),/HTTPS/);});
