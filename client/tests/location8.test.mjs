import test from 'node:test';
import assert from 'node:assert/strict';
import {makeLocation,readLocation,locateOnce,pin} from '../src/utils/location8.mjs';
import {splitMessageLinks} from '../src/utils/manchatLinks.mjs';
test('pin coordinate limits',()=>{
 assert.equal(pin(0,0),'0.00000,0.00000');
 assert.equal(pin(-90,180),'-90.00000,180.00000');
 for(const pair of [[91,0],[0,-181],[NaN,1],[1,Infinity],['1',2]])assert.throws(()=>pin(...pair));
});
test('Gujarati place and link round trip',()=>{
 const p=makeLocation('રાજકોટ, ગુજરાત & A #1');
 assert.deepEqual(readLocation(p.text),p);
 assert.equal(new URL(p.href).searchParams.get('query'),p.query);
 assert.equal(splitMessageLinks(p.text).at(-1).href,p.href);
});
test('modified destinations never become cards',()=>{
 const p=makeLocation('Rajkot');
 for(const text of [p.text.replace('www.google.com','example.org'),p.text+'x',p.text.replace('Rajkot','Other'),'📍 test',null])assert.equal(readLocation(text),null);
});
test('reject invalid text',()=>{
 for(const q of ['   ','a\nb','a'.repeat(161),'a\u202eb',null])assert.equal(makeLocation(q),null);
});
test('one position request with no tracking',async()=>{
 let calls=0;
 const geo={getCurrentPosition(ok,fail,opts){calls++;assert.equal(opts.maximumAge,0);assert.equal(opts.timeout,15000);ok({coords:{latitude:22.3,longitude:70.8,accuracy:12.4}})}};
 assert.deepEqual(await locateOnce(true,geo),{query:'22.30000,70.80000',accuracy:13});
 assert.equal(calls,1);
});
test('insecure or unsupported browser',async()=>{
 await assert.rejects(locateOnce(false,{getCurrentPosition(){assert.fail()}}),/HTTPS/);
 await assert.rejects(locateOnce(true,null),/HTTPS/);
});
test('denial, unavailable and timeout',async()=>{
 for(const [code,pattern] of [[1,/Permission denied/],[2,/unavailable/],[3,/timed out/]])
  await assert.rejects(locateOnce(true,{getCurrentPosition(ok,fail){fail({code})}}),pattern);
});
