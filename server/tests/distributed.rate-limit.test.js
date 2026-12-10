'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createStore, createMongoLimiter, configuredStore, hasTTL } = require('../services/distributedRateLimit');
const api = require('../middleware/apiSecurity');
const secret = 'ab'.repeat(32);
function fixture() {
  let time = 1000, index = true, failures = 0, duplicates = 0;
  const rows = new Map();
  const collection = {
    listIndexes: () => ({ toArray: async () => index ? [{ key: { expiresAt: 1 }, expireAfterSeconds: 0 }] : [] }),
    async findOneAndUpdate(filter, update, opts) {
      assert.equal(opts.upsert, true); assert.equal(opts.returnDocument, 'after');
      if (failures) { failures--; throw Error('private DB error'); }
      if (duplicates) { duplicates--; throw Object.assign(Error('race'), {code: 11000}); }
      const set = update[0].$set;
      const count = Math.min((rows.get(filter._id)?.count || 0) + 1, set.count.$min[1]);
      const row = { _id: filter._id, count, expiresAt: set.expiresAt };
      rows.set(filter._id, row); return row;
    },
  };
  return { rows, store: () => createStore({ getCollection: () => collection, secret, now: () => time }), setTime: v => time = v, index: v => index = v, fail: () => failures++, duplicate: () => duplicates++ };
}
const request = { scope: 'login:phone', key: '6000000001', limit: 3, windowMs: 10000 };
async function run(fn, req) {
  const result = { status: 200, headers: {}, passed: false };
  const res = { set(k,v){result.headers[k]=v;return this;}, status(v){result.status=v;return this;}, json(v){result.body=v;return this;} };
  await fn(req,res,()=>{result.passed=true;}); return result;
}
test('shared counters across independent store instances and restarts', async () => {
  const f=fixture(); const a=f.store(), b=f.store();
  assert((await a.take(request)).allowed); assert((await b.take(request)).allowed); assert((await f.store().take(request)).allowed);
  const blocked=await b.take(request); assert.deepEqual(blocked,{allowed:false,retryAfter:9});
});
test('parallel requests allow exactly the configured limit', async () => {
  const f=fixture(); const stores=[f.store(),f.store()];
  const results=await Promise.all(Array.from({length:20},(_,i)=>stores[i%2].take(request)));
  assert.equal(results.filter(r=>r.allowed).length,3); assert.equal([...f.rows.values()][0].count,4);
});
test('window rollover and TTL date', async () => {
  const f=fixture(),s=f.store(); for(let i=0;i<4;i++) await s.take(request);
  assert.equal([...f.rows.values()][0].expiresAt.getTime(),70000);
  f.setTime(10000); assert((await s.take(request)).allowed); assert.equal(f.rows.size,2);
});
test('keys and routes isolated and identifiers not stored in plaintext',async()=>{
  const f=fixture(),s=f.store(); for(let i=0;i<4;i++) await s.take(request);
  assert((await s.take({...request,key:'6000000002'})).allowed); assert((await s.take({...request,scope:'otp:phone'})).allowed);
  for(const row of f.rows.values()){assert.match(row._id,/^[a-f0-9]{64}$/);assert(!JSON.stringify(row).includes(request.key));}
});
test('first insert duplicate race retried',async()=>{const f=fixture();f.duplicate();assert((await f.store().take(request)).allowed);});
test('missing TTL fails closed and can recover after index creation',async()=>{const f=fixture(),s=f.store();f.index(false);await assert.rejects(s.take(request));f.index(true);assert((await s.take(request)).allowed);});
test('middleware 429 has retry header and body',async()=>{const f=fixture(),s=f.store();const m=createMongoLimiter({store:s,...request,key:r=>r.ip});for(let i=0;i<3;i++)assert((await run(m,{ip:'a'})).passed);const r=await run(m,{ip:'a'});assert.equal(r.status,429);assert.equal(r.headers['Retry-After'],'9');assert.equal(r.body.retryAfter,9);assert(!r.passed);});
test('database errors fail closed without exposing internal details',async()=>{const f=fixture();f.fail();const m=createMongoLimiter({store:f.store(),...request,key:r=>r.ip});const r=await run(m,{ip:'a'});assert.equal(r.status,503);assert(!r.passed);assert(!JSON.stringify(r).includes('private'));});
test('production refuses memory or missing key and development defaults to memory',()=>{assert.equal(configuredStore({}),null);assert.throws(()=>configuredStore({NODE_ENV:'production',MANCHAT_RATE_LIMIT_STORE:'memory'}));assert.throws(()=>configuredStore({NODE_ENV:'production'}));assert.equal(typeof configuredStore({NODE_ENV:'production',RATE_LIMIT_KEY_SECRET:secret}).take,'function');});
test('TTL check rejects partial or unrelated indexes',()=>{assert(!hasTTL([{key:{expiresAt:1},expireAfterSeconds:0,partialFilterExpression:{active:true}}]));assert(!hasTTL([{key:{other:1},expireAfterSeconds:0}]));assert(hasTTL([{key:{expiresAt:1},expireAfterSeconds:0}]));});
test('existing route policy preserved with distributed store',async()=>{const calls=[],routes=new Map();api.installAfterParsing({use(){},post(route,...handlers){routes.set(route,handlers);}},{store:{async take(p){calls.push(p);return {allowed:true,retryAfter:10};}}});const expected=[['/api/auth/login',30,10],['/api/auth/register',20,5],['/api/auth/reset-password',20,5],['/api/otp/send-otp',20,5],['/api/otp/verify-otp',40,10]];for(const [route,ip,phone] of expected){const [a,b,c]=routes.get(route);const req={ip:'a',body:{phone:'6000000001'},is:()=>true};assert((await run(a,req)).passed);assert((await run(b,req)).passed);assert((await run(c,req)).passed);assert.equal(calls.at(-2).limit,ip);assert.equal(calls.at(-1).limit,phone);assert.equal(calls.at(-1).windowMs,900000);assert.equal(calls.at(-1).scope,route+':phone');}});
