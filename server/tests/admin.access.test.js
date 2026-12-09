const test=require('node:test');
const assert=require('node:assert/strict');
const {createRequireAdmin}=require('../middleware/requireAdmin');
const user={_id:'a',isBlocked:false,isPhoneVerified:true};
async function run(req, lookup){let status=200,body,next=0,cache;await createRequireAdmin(lookup)(req,{set(k,v){if(k==='Cache-Control')cache=v;},status(v){status=v;return this;},json(v){body=v;return this;}},()=>next++);return {status,body,next,cache};}
test('missing authentication denied',async()=>{assert.equal((await run({},()=>true)).status,401);});
test('ordinary user denied even with forged role',async()=>{assert.equal((await run({user:{...user,role:'admin'},body:{role:'admin'}},()=>false)).status,403);});
test('database grant allows verified active account',async()=>{const r=await run({user},id=>id==='a');assert.equal(r.next,1);assert.equal(r.cache,'no-store');});
test('blocked account denied',async()=>{assert.equal((await run({user:{...user,isBlocked:true}},()=>true)).status,403);});
test('unverified account denied',async()=>{assert.equal((await run({user:{...user,isPhoneVerified:false}},()=>true)).status,403);});
test('database failure fails closed',async()=>{assert.equal((await run({user},()=>{throw Error('db');})).status,503);});
test('revocation checked on subsequent request',async()=>{let grant=true;const lookup=()=>grant;assert.equal((await run({user},lookup)).next,1);grant=false;assert.equal((await run({user},lookup)).status,403);});
