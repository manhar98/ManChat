'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createStore } = require('../services/distributedRateLimit');
const { createSmsQuota, normalizeIP, DAY } = require('../services/smsQuotaService');
const { patch } = require('../scripts/apply-step7c.cjs');
const phone='6000000001', ip='127.0.0.1';
function fixture(overrides={}) {
  let time=1000, broken=false, ttl=true;
  const env={SMS_SEND_ENABLED:'true',SMS_DAILY_PHONE_LIMIT:'2',SMS_DAILY_IP_LIMIT:'3',SMS_DAILY_GLOBAL_LIMIT:'4',...overrides};
  const rows=new Map(), calls=[];
  const c={listIndexes:()=>({toArray:async()=>ttl?[{key:{expiresAt:1},expireAfterSeconds:0}]:[]}),async findOneAndUpdate(filter,update){
    if(broken)throw Error('private database detail');
    const set=update[0].$set;
    const row={_id:filter._id,count:Math.min((rows.get(filter._id)?.count||0)+1,set.count.$min[1]),expiresAt:set.expiresAt};
    rows.set(filter._id,row);return row;
  }};
  function quota() {
    const store=createStore({getCollection:()=>c,secret:'ab'.repeat(32),now:()=>time});
    return createSmsQuota({env,now:()=>time,getStore:()=>({take(p){calls.push(p);return store.take(p);}})});
  }
  return {quota,rows,calls,env,setTime:v=>time=v,breakDB:()=>broken=true,disableTTL:()=>ttl=false};
}
test('mobile quota shared across register and reset and independent service instances',async()=>{
  const f=fixture(),a=f.quota(),b=f.quota();
  assert((await a({phone,ip,purpose:'register'})).allowed);
  assert((await b({phone,ip,purpose:'reset-password'})).allowed);
  assert.deepEqual(await f.quota()({phone,ip,purpose:'register'}),{allowed:false,status:429,retryAfter:86399});
  assert.equal(f.calls.filter(c=>c.scope==='sms-daily:global').length,2);
});
test('IP quota applies across different phone numbers',async()=>{
  const f=fixture(),q=f.quota();for(let i=1;i<=3;i++)assert((await q({phone:'600000000'+i,ip})).allowed);
  assert.equal((await q({phone:'6000000004',ip})).status,429);
  assert.equal(f.calls.filter(c=>c.scope==='sms-daily:global').length,3);
});
test('parallel global reservations never exceed configured cap in shared store mock',async()=>{
  const f=fixture();const a=f.quota(),b=f.quota();
  const r=await Promise.all(Array.from({length:20},(_,i)=>(i%2?a:b)({phone:String(6000000000+i),ip:'192.0.2.'+(i+1)})));
  assert.equal(r.filter(v=>v.allowed).length,4);assert(r.filter(v=>!v.allowed).every(v=>v.status===429));
});
test('daily rollover and TTL expiry',async()=>{
  const f=fixture({SMS_DAILY_PHONE_LIMIT:'1'}),q=f.quota();assert((await q({phone,ip})).allowed);assert.equal((await q({phone,ip})).status,429);
  assert([...f.rows.values()].every(r=>r.expiresAt.getTime()===DAY+60000));
  f.setTime(DAY);assert((await q({phone,ip})).allowed);
});
test('hashed keys contain no plaintext phone or IP',async()=>{
  const f=fixture();await f.quota()({phone,ip});for(const row of f.rows.values()){assert.match(row._id,/^[a-f0-9]{64}$/);assert(!JSON.stringify(row).includes(phone));assert(!JSON.stringify(row).includes(ip));}
});
test('disabled or missing emergency switch never touches database',async()=>{
  for(const env of [{SMS_SEND_ENABLED:'false'},{}]){const q=createSmsQuota({env,getStore:()=>{throw Error('must not reach store');}});assert.deepEqual(await q({phone,ip}),{allowed:false,status:503,retryAfter:60});}
});
test('invalid quota configuration fails closed',async()=>{
  for(const v of ['0','-1','1.5','1000000','abc','']){const f=fixture({SMS_DAILY_GLOBAL_LIMIT:v});assert.equal((await f.quota()({phone,ip})).status,503);assert.equal(f.calls.length,0);}
});
test('missing TTL or failed database blocks SMS',async()=>{
  for(const fail of ['disableTTL','breakDB']){const f=fixture();f[fail]();assert.deepEqual(await f.quota()({phone,ip}),{allowed:false,status:503,retryAfter:60});}
});
test('invalid phone or IP fails before reservation; mapped IPv4 canonicalized',async()=>{
  const f=fixture(),q=f.quota();assert.equal((await q({phone:'bad',ip})).status,503);assert.equal((await q({phone,ip:'bad'})).status,503);assert.equal(f.calls.length,0);
  assert.equal(normalizeIP('::ffff:127.0.0.1'),ip);assert.equal(normalizeIP('2001:0db8:0:0:0:0:0:1'),'2001:db8::1');
});
test('cross-midnight reservation never authorizes a send',async()=>{
  let t=DAY-1;const q=createSmsQuota({env:{SMS_SEND_ENABLED:'true'},now:()=>t,getStore:()=>({async take(){t=DAY;return {allowed:true,retryAfter:1};}})});assert.equal((await q({phone,ip})).status,503);
});
test('malformed store result fails closed',async()=>{
  const q=createSmsQuota({env:{SMS_SEND_ENABLED:'true'},getStore:()=>({take:async()=>({allowed:true})})});assert.equal((await q({phone,ip})).status,503);
});
// Read the locally installed controller, mock DB and provider; never send real SMS.
const source=fs.readFileSync(path.resolve(__dirname,'../controllers/otpController.js'),'utf8');
function controller({quota=async()=>({allowed:true}),cooldown=false,providerFailure=false}={}){
  const calls=[];
  const mocks={
    '../models/SmsOTP':{async findOneAndUpdate(){calls.push('challenge');if(cooldown)throw Object.assign(Error('duplicate'),{code:11000});return {};},async updateOne(f,u){calls.push(u.$set.state);return {matchedCount:1};}},
    '../services/smsQuotaService':{async reserveSmsQuota(input){calls.push('quota');return quota(input);}},
    '../services/smsService':{async sendSMSOTP(){calls.push('provider');if(providerFailure)throw Error('timeout');return 'fake-request';},async verifySMSOTP(){throw Error('not used');}},
  };
  const mod={exports:{}};
  vm.runInNewContext(source,{module:mod,exports:mod.exports,require:n=>Object.hasOwn(mocks,n)?mocks[n]:require(n),console:{error(){}},Buffer,Date});
  return {calls,async send(body={phone,purpose:'register'}){
    const out={headers:{}};const res={set(k,v){out.headers[k]=v;return this;},status(v){out.status=v;return this;},json(v){out.body=v;return this;}};
    await mod.exports.sendOTP({body,ip},res);return out;
  }};
}
test('installer is idempotent and refuses unrelated source',()=>{assert.equal(patch(source),source);assert.throws(()=>patch('unrelated'));});
test('invalid input never reserves or calls provider',async()=>{const c=controller();assert.equal((await c.send({phone:'bad',purpose:'register'})).status,400);assert.equal(c.calls.length,0);});
test('existing cooldown blocks before quota and provider',async()=>{const c=controller({cooldown:true});assert.equal((await c.send()).status,429);assert.deepEqual(c.calls,['challenge']);});
test('quota denial returns retry header and body and never calls MSG91',async()=>{const c=controller({quota:async()=>({allowed:false,status:429,retryAfter:123})});const r=await c.send();assert.equal(r.status,429);assert.equal(r.headers['Retry-After'],'123');assert.equal(r.body.retryAfter,123);assert.deepEqual(c.calls,['challenge','quota','failed']);});
test('quota database failure blocks provider',async()=>{const c=controller({quota:async()=>({allowed:false,status:503,retryAfter:60})});assert.equal((await c.send()).status,503);assert.deepEqual(c.calls,['challenge','quota','failed']);});
test('successful send reserves before provider and preserves response',async()=>{const c=controller();const r=await c.send();assert.equal(r.status,201);assert.equal(r.body.expiresIn,300);assert.equal(r.body.resendAfter,60);assert.deepEqual(c.calls,['challenge','quota','provider','pending']);});
test('provider failure retains reserved quota and marks challenge failed',async()=>{const f=fixture({SMS_DAILY_PHONE_LIMIT:'1'}),q=f.quota();const c=controller({quota:q,providerFailure:true});assert.equal((await c.send()).status,503);assert.equal((await c.send()).status,429);assert.equal(c.calls.filter(v=>v==='provider').length,1);});
