'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { checkOtpIndexes } = require('../services/otpDatabaseHealth');
const ttl = () => ({ key: { expiresAt: 1 }, expireAfterSeconds: 0 });
const unique = () => ({ key: { phone: 1 }, unique: true });
function fixture(overrides = {}) {
  const data = { users: [unique()], smsotpchallenges: [ttl()], authratelimits: [ttl()], ...overrides };
  const accessed = [];
  const db = {
    listCollections: () => ({ toArray: async () => Object.keys(data).map(name => ({ name })) }),
    collection(name) {
      accessed.push(name);
      return { listIndexes: () => ({ toArray: async () => data[name] }) };
    },
  };
  return { db, data, accessed };
}
const statuses = async db => (await checkOtpIndexes(db)).map(r => r.status);
test('healthy database passes all three required indexes', async () => {
  const f = fixture(); assert.deepEqual(await statuses(f.db), ['READY','READY','READY']);
  assert.deepEqual(f.accessed, ['users','smsotpchallenges','authratelimits']);
});
test('missing OTP collection is reported without opening it', async () => {
  const f = fixture(); delete f.data.smsotpchallenges;
  assert.deepEqual(await statuses(f.db), ['READY','MISSING_COLLECTION','READY']);
  assert.ok(!f.accessed.includes('smsotpchallenges'));
});
test('missing rate limit TTL is reported', async () => {
  assert.equal((await statuses(fixture({ authratelimits: [] }).db))[2], 'MISSING_INDEX');
});
test('nonunique phone index is not accepted', async () => {
  assert.equal((await statuses(fixture({ users: [{key:{phone:1}}] }).db))[0], 'REVIEW_OPTIONS');
});
test('sparse and partial unique phone indexes are not accepted', async () => {
  for (const options of [{sparse:true},{partialFilterExpression:{phone:{$exists:true}}}]) {
    assert.equal((await statuses(fixture({users:[{...unique(),...options}]}).db))[0], 'REVIEW_OPTIONS');
  }
});
test('compound phone index is not accepted as global phone uniqueness', async () => {
  assert.equal((await statuses(fixture({users:[{key:{phone:1,name:1},unique:true}]}).db))[0], 'MISSING_INDEX');
});
test('ordinary expiresAt index does not satisfy TTL requirement', async () => {
  assert.equal((await statuses(fixture({smsotpchallenges:[{key:{expiresAt:1}}]}).db))[1], 'REVIEW_OPTIONS');
});
test('nonzero, partial and sparse TTL indexes are flagged for review', async () => {
  for (const options of [{expireAfterSeconds:60},{partialFilterExpression:{state:'failed'}},{sparse:true}]) {
    assert.equal((await statuses(fixture({smsotpchallenges:[{...ttl(),...options}]}).db))[1], 'REVIEW_UNEXPECTED_TTL');
  }
});
test('unexpected TTL on users or another expiry field is flagged', async () => {
  const extra = {key:{createdAt:1},expireAfterSeconds:60};
  assert.deepEqual(await statuses(fixture({users:[unique(),extra],authratelimits:[ttl(),extra]}).db), ['REVIEW_UNEXPECTED_TTL','READY','REVIEW_UNEXPECTED_TTL']);
});
test('equivalent index names are accepted and unrelated collections ignored', async () => {
  const f = fixture({smsotpchallenges:[{...ttl(),name:'other_name'}],messages:[]});
  assert.deepEqual(await statuses(f.db), ['READY','READY','READY']);
  assert.ok(!f.accessed.includes('messages'));
});
test('metadata errors propagate rather than claiming ready', async () => {
  const f = fixture(); f.db.collection = () => ({listIndexes:()=>({toArray:async()=>{throw Error('unavailable');}})});
  await assert.rejects(checkOtpIndexes(f.db), /unavailable/);
});
test('malformed metadata is rejected', async () => {
  await assert.rejects(checkOtpIndexes(fixture({users:null}).db), /Invalid index metadata/);
});
