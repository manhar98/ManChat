import test from 'node:test';import assert from 'node:assert/strict';import {checkHomeserver,checkCrypto} from '../src/matrix/readiness.mjs';
test('versions accepted',async()=>assert.deepEqual(await checkHomeserver(async()=>({ok:true,json:async()=>({versions:['v1.11']})})),['v1.11']));
test('invalid versions rejected',async()=>assert.rejects(checkHomeserver(async()=>({ok:true,json:async()=>({versions:[]})}))));
test('HTTP failure rejected',async()=>assert.rejects(checkHomeserver(async()=>({ok:false}))));
test('insecure context rejected',async()=>assert.rejects(checkCrypto({secure:false})));
test('non-test account rejected',async()=>assert.rejects(checkCrypto({secure:true,username:'real',password:'x'})));
for(const fail of [false,true])test(`crypto ${fail?'failure':'success'} cleans session`,async()=>{let loggedOut=0,stopped=0;const createClient=opts=>opts.accessToken?{initRustCrypto:async o=>{assert.equal(o.useIndexedDB,false);if(fail)throw Error('failure')},getCrypto:()=>({}),logout:async()=>{loggedOut++},stopClient:()=>{stopped++}}:{loginRequest:async()=>({access_token:'mock',user_id:'@alice:manchat.test',device_id:'D'})};const p=checkCrypto({createClient,username:'alice',password:'test',secure:true});if(fail)await assert.rejects(p);else assert.equal(await p,true);assert.equal(loggedOut,1);assert.equal(stopped,1)});
