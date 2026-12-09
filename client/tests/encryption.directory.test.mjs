import test from 'node:test';import assert from 'node:assert/strict';import {webcrypto as crypto} from 'node:crypto';import {getDirectoryPublicKey} from '../src/security/publicKeyDirectory.mjs';
const id='a'.repeat(24);function fixture(){const map=new Map();return {map,store:{get:k=>map.get(k),add:(k,v)=>map.set(k,v)}};}
test('public only and private nonextractable',async()=>{const {map,store}=fixture();const key=await getDirectoryPublicKey({accountId:id,crypto,store});assert.deepEqual(Object.keys(key).sort(),['crv','kty','x','y']);assert.equal([...map.values()][0].privateKey.extractable,false);});
test('stable key and account isolation',async()=>{const {store}=fixture();const run=accountId=>getDirectoryPublicKey({accountId,crypto,store});assert.deepEqual(await run(id),await run(id));assert.notDeepEqual(await run(id),await run('b'.repeat(24)));});
test('invalid account rejects',async()=>{await assert.rejects(getDirectoryPublicKey({accountId:'bad',crypto,store:fixture().store}));});
