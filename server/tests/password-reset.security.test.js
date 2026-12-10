'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const grantUtils = require('../utils/otpGrant');
const phone = '6000000010';
const id = '507f1f77bcf86cd799439011';
const token = 'a'.repeat(64);
const password = 'ManChatTest@12345';
const digest = value => createHash('sha256').update(value, 'ascii').digest('hex');

function setup({ version = 3, missing = false, stale = false, matrixFailure = false, dbFailure = false, legacy = false } = {}) {
  const calls = { lookup: 0, grant: 0, hash: 0, update: 0, disconnect: 0, matrix: 0 };
  const user = { _id: id, phone, ...(legacy ? {} : { sessionVersion: version }) };
  const row = { phone, purpose: 'reset-password', state: 'verified', isVerified: true,
    verificationGrantHash: digest(token), expiresAt: new Date(Date.now() + 300000), nextSendAt: new Date(Date.now() + 60000) };
  const originalCooldown = row.nextSendAt;
  const User = {
    async findOne() { calls.lookup++; if (dbFailure) throw Error('private database details'); return missing ? null : { ...user }; },
    async updateOne(filter, update) {
      calls.update++;
      assert.equal(filter._id, id);
      if (legacy || version === 0) assert.deepEqual(JSON.parse(JSON.stringify(filter.$or)), [{sessionVersion:0},{sessionVersion:{$exists:false}}]);
      else assert.equal(filter.sessionVersion, version);
      if (stale) return { matchedCount: 0 };
      assert.equal(update.$inc.sessionVersion, 1);
      user.password = update.$set.password;
      user.sessionVersion = (user.sessionVersion ?? 0) + 1;
      return { matchedCount: 1 };
    },
  };
  const OTP = {
    async findOneAndUpdate(filter, update) {
      calls.grant++;
      if (filter.phone !== row.phone || filter.purpose !== row.purpose || filter.state !== row.state ||
          filter.isVerified !== row.isVerified || filter.verificationGrantHash !== row.verificationGrantHash ||
          !(row.expiresAt > filter.expiresAt.$gt)) return null;
      Object.assign(row, update.$set);
      for (const field of Object.keys(update.$unset)) delete row[field];
      return row;
    },
    async findOneAndDelete() { throw Error('Do not delete challenge'); },
  };
  const mocks = {
    '../models/User': User,
    '../models/SmsOTP': OTP,
    '../utils/otpGrant': grantUtils,
    '../services/matrixSessionService': {
      options(body, reset) {
        assert.equal(reset, true);
        if (!body.matrixAction) return null;
        if (body.matrixConfirmation !== 'REVOKE_MATRIX_DEVICES') throw Error('confirmation required');
        return { action: body.matrixAction };
      },
      async applyMatrixAction(userId, option) {
        calls.matrix++;
        assert.equal(userId, id);
        if (matrixFailure) throw Error('private Matrix details');
        return option ? 'completed' : 'not-requested';
      },
    },
    bcryptjs: { async hash(value, rounds) { calls.hash++; assert.equal(value, password); assert.equal(rounds, 12); return 'mock-bcrypt-hash'; } },
    '../utils/sessionSecurity': { issueToken() {}, validSecret() {} },
  };
  const file = path.join(__dirname, '../controllers/authController.js');
  const module = { exports: {} };
  vm.runInThisContext('(function(require,module,exports){\n' + fs.readFileSync(file,'utf8') + '\n})', { filename: file })(
    name => { if (!Object.hasOwn(mocks, name)) throw Error('Unexpected import: ' + name); return mocks[name]; }, module, module.exports);
  const resetPassword = module.exports.resetPassword;
  async function reset(overrides = {}) {
    const res = { statusCode: 200, data: null, status(n) { this.statusCode = n; return this; }, json(data) { this.data = data; return this; } };
    await resetPassword({ body: { phone, password, verificationToken: token, ...overrides }, app: { get: () => ({ in: room => ({ disconnectSockets: flag => { assert.equal(room, id); assert.equal(flag, true); calls.disconnect++; } }) }) } }, res);
    return res;
  }
  return { reset, calls, row, user, originalCooldown };
}

test('invalid inputs rejected before grant and account lookup', async () => {
  const s = setup();
  for (const body of [{phone:'1234567890'}, {password:'short'}, {password:'😀'.repeat(30)}, {verificationToken:'bad'}, {verificationToken:undefined}]) assert.equal((await s.reset(body)).statusCode,400);
  assert.equal(s.calls.grant,0); assert.equal(s.calls.lookup,0); assert.equal(s.calls.hash,0);
});
test('invalid grant cannot lookup account or hash password', async () => {
  const s = setup(); assert.equal((await s.reset({verificationToken:'b'.repeat(64)})).statusCode,400); assert.equal(s.calls.lookup,0); assert.equal(s.calls.hash,0);
});
test('wrong purpose, phone and expired grants rejected', async () => {
  for (const mode of ['purpose','phone','expiry']) { const s=setup(); if(mode==='purpose') s.row.purpose='register'; if(mode==='phone') s.row.phone='6000000011'; if(mode==='expiry') s.row.expiresAt=new Date(0); assert.equal((await s.reset()).statusCode,400); assert.equal(s.calls.lookup,0); }
});
test('missing account is not disclosed before grant verification', async () => {
  const s=setup({missing:true}); const invalid=await s.reset({verificationToken:'b'.repeat(64)}); assert.equal(s.calls.lookup,0); const valid=await s.reset(); assert.equal(valid.statusCode,400); assert.deepEqual(valid.data,invalid.data); assert.equal(s.calls.hash,0);
});
test('valid reset revokes session and retains cooldown; replay rejected', async () => {
  const s=setup(); const res=await s.reset(); assert.equal(res.statusCode,200); assert.equal(res.data.matrixStatus,'not-requested'); assert.equal(s.user.sessionVersion,4); assert.equal(s.user.password,'mock-bcrypt-hash'); assert.equal(s.row.state,'consumed'); assert.equal(s.row.verificationGrantHash,undefined); assert.equal(s.row.nextSendAt,s.originalCooldown); assert.equal((await s.reset()).statusCode,400); assert.equal(s.calls.update,1); assert.equal(s.calls.disconnect,1); assert.equal(s.calls.matrix,1);
});
test('concurrent same-grant reset only succeeds once', async () => {
  const s=setup(); const results=await Promise.all([s.reset(),s.reset()]); assert.deepEqual(results.map(r=>r.statusCode).sort(),[200,400]); assert.equal(s.calls.update,1);
});
test('stale session version prevents overwriting account', async () => {
  const s=setup({stale:true}); assert.equal((await s.reset()).statusCode,409); assert.equal(s.calls.disconnect,0); assert.equal(s.calls.matrix,0);
});
test('legacy account without session version is supported', async () => {
  const s=setup({legacy:true}); assert.equal((await s.reset()).statusCode,200); assert.equal(s.user.sessionVersion,1);
});
test('Matrix recovery needs explicit confirmation before consuming grant', async () => {
  const s=setup(); assert.equal((await s.reset({matrixAction:'reset'})).statusCode,400); assert.equal(s.calls.grant,0);
});
test('confirmed Matrix recovery preserves optional action', async () => {
  const s=setup(); const res=await s.reset({matrixAction:'reset',matrixConfirmation:'REVOKE_MATRIX_DEVICES',matrixPassword:'SeparateMatrixPassword123'}); assert.equal(res.statusCode,200); assert.equal(res.data.matrixStatus,'completed');
});
test('Matrix failure after ManChat update reports unconfirmed', async () => {
  const s=setup({matrixFailure:true}); const res=await s.reset({matrixAction:'reset',matrixConfirmation:'REVOKE_MATRIX_DEVICES',matrixPassword:'SeparateMatrixPassword123'}); assert.equal(res.statusCode,200); assert.equal(res.data.matrixStatus,'unconfirmed'); assert.equal(s.user.sessionVersion,4); assert.equal(s.calls.disconnect,1);
});
test('database errors do not expose internal details', async () => {
  const s=setup({dbFailure:true}); const res=await s.reset(); assert.equal(res.statusCode,500); assert.equal(res.data.message,'Authentication service failed'); assert.equal(s.calls.update,0);
});
