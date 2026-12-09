import test from 'node:test';import assert from 'node:assert/strict';import {encryptBytes,decryptBytes,localMxc,safeName,MAX_FILE} from '../src/matrix/attachments.mjs';
const bytes=new TextEncoder().encode('ManChat test file');
test('real WebCrypto roundtrip',async()=>{const e=await encryptBytes(bytes);assert.notDeepEqual(new Uint8Array(e.data),bytes);assert.deepEqual(new Uint8Array(await decryptBytes(e.data,e.file)),bytes);});
test('fresh key and IV each time',async()=>{const a=await encryptBytes(bytes),b=await encryptBytes(bytes);assert.notEqual(a.file.key.k,b.file.key.k);assert.notEqual(a.file.iv,b.file.iv);});
test('tamper rejected',async()=>{const e=await encryptBytes(bytes);new Uint8Array(e.data)[0]^=1;await assert.rejects(decryptBytes(e.data,e.file),/Integrity/);});
test('bad metadata rejected',async()=>{const e=await encryptBytes(bytes);await assert.rejects(decryptBytes(e.data,{...e.file,v:'v1'}));});
test('empty and oversize rejected',async()=>{await assert.rejects(encryptBytes(new Uint8Array()));await assert.rejects(encryptBytes(new Uint8Array(MAX_FILE+1)));});
test('local MXC only',()=>{assert.equal(localMxc('mxc://manchat.test/abc_12'),'abc_12');for(const s of ['https://evil.test/a','mxc://evil.test/a','mxc://manchat.test/../a'])assert.throws(()=>localMxc(s));});
test('safe download names',()=>{assert.ok(!safeName('../a.exe').includes('/'));assert.ok(safeName('a.exe').endsWith('.download'));});
