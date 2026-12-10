'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const User = require('../models/User');
const SmsOTP = require('../models/SmsOTP');
const bcrypt = require('bcryptjs');
const sessionSecurity = require('../utils/sessionSecurity');
const sms = require('../services/smsService');
const quota = require('../services/smsQuotaService');
const phone = '6000000001'; // Synthetic input; never sent to provider.
const password = 'Privacy-test-password-123';
const body = { name:'Privacy Test', phone, password, verificationToken:'a'.repeat(64) };
function response() {
  return { statusCode:200, data:null, headers:{}, status(n){this.statusCode=n;return this;}, json(v){this.data=v;return this;}, set(k,v){this.headers[k]=v;return this;} };
}
async function run(handler, input) {
  const res = response();
  await handler({body:input,ip:'127.0.0.1'},res);
  return {status:res.statusCode,body:res.data};
}
test('ManChat account enumeration regression (mocked database and SMS)', async t => {
  let account = null, grant = false, sending = false, matches = false;
  const ordinary = {_id:'507f1f77bcf86cd799439011',phone,name:'Privacy Test',password:'mock-hash',sessionVersion:0,isPhoneVerified:true,isBlocked:false};
  const lookup = t.mock.method(User,'findOne',async()=>account);
  const compare = t.mock.method(bcrypt,'compare',async()=>matches);
  const hash = t.mock.method(bcrypt,'hash',async()=> 'mock-hash');
  const create = t.mock.method(User,'create',async()=>{throw Error('Unexpected creation');});
  const update = t.mock.method(User,'updateOne',async()=>{throw Error('Unexpected update');});
  t.mock.method(sessionSecurity,'validSecret',()=>true);
  const token = t.mock.method(sessionSecurity,'issueToken',()=>{throw Error('Unexpected JWT');});
  t.mock.method(SmsOTP,'findOneAndUpdate',async()=>sending ? {} : grant ? (grant=false,{state:'consumed'}) : null);
  t.mock.method(SmsOTP,'updateOne',async()=>({matchedCount:1}));
  const reserve = t.mock.method(quota,'reserveSmsQuota',async()=>({allowed:true}));
  const provider = t.mock.method(sms,'sendSMSOTP',async()=> 'mock-provider-id');
  t.mock.method(sms,'verifySMSOTP',async()=>{throw Error('Unexpected verification');});
  // Load controllers only after mocking dependencies; no network connections.
  const {registerUser,loginUser,resetPassword} = require('../controllers/authController');
  const {sendOTP} = require('../controllers/otpController');
  await t.test('invalid registration grant cannot distinguish existing account',async()=>{
    const before=lookup.mock.callCount();
    account=null; grant=false; const a=await run(registerUser,body);
    account=ordinary; const b=await run(registerUser,body);
    assert.equal(a.status,400); assert.deepEqual(a,b); assert.equal(lookup.mock.callCount(),before);
  });
  await t.test('invalid reset grant cannot distinguish existing account',async()=>{
    const before=lookup.mock.callCount();
    account=null; grant=false; const a=await run(resetPassword,body);
    account=ordinary; const b=await run(resetPassword,body);
    assert.equal(a.status,400); assert.deepEqual(a,b); assert.equal(lookup.mock.callCount(),before);
  });
  await t.test('wrong password hides missing, blocked and unverified accounts',async()=>{
    matches=false; account=null; const before=compare.mock.callCount(); const a=await run(loginUser,body);
    assert.equal(a.status,401);
    for(const user of [ordinary,{...ordinary,isBlocked:true},{...ordinary,isPhoneVerified:false}]) {
      account=user; assert.deepEqual(await run(loginUser,body),a);
    }
    assert.equal(compare.mock.callCount()-before,4);
  });
  await t.test('even a matching dummy comparison cannot log in missing account',async()=>{
    account=null; matches=true; const a=await run(loginUser,body); assert.equal(a.status,401); matches=false;
  });
  await t.test('verified blocked or unverified account still denied',async()=>{
    matches=true;
    for(const user of [{...ordinary,isBlocked:true},{...ordinary,isPhoneVerified:false}]) {
      account=user; assert.equal((await run(loginUser,body)).status,403);
    }
    matches=false;
  });
  await t.test('send OTP does not query user existence for either purpose',async()=>{
    sending=true; const before=lookup.mock.callCount(); const p=provider.mock.callCount(); const q=reserve.mock.callCount();
    try {
      for(const purpose of ['register','reset-password']) {
        account=null; const a=await run(sendOTP,{phone,purpose});
        account=ordinary; const b=await run(sendOTP,{phone,purpose});
        assert.equal(a.status,201); assert.deepEqual(a,b);
      }
      assert.equal(lookup.mock.callCount(),before); assert.equal(provider.mock.callCount()-p,4); assert.equal(reserve.mock.callCount()-q,4);
    } finally {sending=false;}
  });
  await t.test('privacy rejection never writes account or issues token',()=>{
    assert.equal(hash.mock.callCount(),0); assert.equal(create.mock.callCount(),0); assert.equal(update.mock.callCount(),0); assert.equal(token.mock.callCount(),0);
  });
});
