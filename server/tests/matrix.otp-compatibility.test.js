'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const grantUtils = require('../utils/otpGrant');
const matrixService = require('../services/matrixSessionService');
const phone = '6000000010';
const id = '507f1f77bcf86cd799439011';
const token = 'a'.repeat(64);
const password = 'ManChatTest@12345';
const digest = value => createHash('sha256').update(value, 'ascii').digest('hex');

function setup({ version = 3, missing = false, stale = false, matrixFailure = false, dbFailure = false, legacy = false, linked = true } = {}) {
  const calls = { lookup: 0, grant: 0, hash: 0, update: 0, disconnect: 0, matrix: 0, mapping: 0, admin: 0 };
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
      options: matrixService.options,
      async applyMatrixAction(userId, option) {
        calls.matrix++;
        assert.equal(userId, id);
        return matrixService.applyMatrixAction(userId, option, {
          Mapping: { findOne(filter) { calls.mapping++; assert.deepEqual(filter,{account:id}); return {lean:async()=>linked?{matrixUserId:'@mc_test:manchat.test'}:null}; } },
          adminFactory: () => ({ async resetPassword(matrixId, matrixPassword) {
            calls.admin++; assert.equal(matrixId,'@mc_test:manchat.test'); assert.equal(matrixPassword,'SeparateMatrixPassword123');
            if(matrixFailure) throw Error('private Matrix details');
          } }),
        });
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

const matrixFields = {matrixAction:'reset',matrixConfirmation:'REVOKE_MATRIX_DEVICES',matrixPassword:'SeparateMatrixPassword123'};
test('normal OTP reset returns actual service status and does not touch Matrix mapping or admin',async()=>{const s=setup();const r=await s.reset();assert.equal(r.statusCode,200);assert.equal(r.data.matrixStatus,'not_requested');assert.equal(s.calls.mapping,0);assert.equal(s.calls.admin,0);assert.equal(s.user.sessionVersion,4);assert.equal(s.calls.disconnect,1);});
test('bad recovery options rejected before grant consumption',async()=>{for(const overrides of [{matrixConfirmation:undefined},{matrixPassword:password},{matrixPassword:'abc'},{matrixPassword:'Separate\0MatrixPassword'},{matrixAction:'revoke'}]){const s=setup();assert.equal((await s.reset({...matrixFields,...overrides})).statusCode,400);assert.equal(s.calls.grant,0);assert.equal(s.calls.admin,0);}});
test('invalid OTP grant cannot invoke Matrix operations',async()=>{const s=setup();assert.equal((await s.reset({...matrixFields,verificationToken:'b'.repeat(64)})).statusCode,400);assert.equal(s.calls.mapping,0);assert.equal(s.calls.admin,0);});
test('explicit recovery invokes linked Matrix account once; OTP replay rejected',async()=>{const s=setup();const r=await s.reset(matrixFields);assert.equal(r.statusCode,200);assert.equal(r.data.matrixStatus,'completed');assert.equal(s.calls.admin,1);assert.equal(s.calls.update,1);assert.equal((await s.reset(matrixFields)).statusCode,400);assert.equal(s.calls.admin,1);});
test('no linked Matrix account is reported accurately',async()=>{const s=setup({linked:false});const r=await s.reset(matrixFields);assert.equal(r.statusCode,200);assert.equal(r.data.matrixStatus,'not_linked');assert.equal(s.calls.admin,0);assert.equal(s.user.sessionVersion,4);});
test('Matrix admin failure after committed reset reports unconfirmed',async()=>{const s=setup({matrixFailure:true});const r=await s.reset(matrixFields);assert.equal(r.statusCode,200);assert.equal(r.data.matrixStatus,'unconfirmed');assert.equal(s.user.sessionVersion,4);assert.equal(s.calls.admin,1);assert.doesNotMatch(JSON.stringify(r.data),/private Matrix details/);});
test('stale session update must not initiate Matrix recovery',async()=>{const s=setup({stale:true});assert.equal((await s.reset(matrixFields)).statusCode,409);assert.equal(s.calls.mapping,0);assert.equal(s.calls.admin,0);});
test('concurrent use of one OTP grant invokes Matrix once',async()=>{const s=setup();const result=await Promise.all([s.reset(matrixFields),s.reset(matrixFields)]);assert.deepEqual(result.map(r=>r.statusCode).sort(),[200,400]);assert.equal(s.calls.admin,1);});
