const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const GroupCall = require('../models/GroupCall');
const id = () => new mongoose.Types.ObjectId();
const host = id(), guest = id(), group = id();
const valid = (overrides = {}) => new GroupCall({ group, host, participants: [{user:host,status:'joined',joinedAt:new Date()}, {user:guest}], ...overrides });
test('voice and active defaults, invitation defaults', async () => {
  const call = valid(); await call.validate();
  assert.equal(call.callType,'voice'); assert.equal(call.status,'active');
  assert.equal(call.participants[1].status,'invited'); assert.equal(call.duration,0);
});
test('four participants accepted', async () => {
  await valid({participants:[host,guest,id(),id()].map(user=>({user}))}).validate();
  assert.equal(GroupCall.MAX_PARTICIPANTS,4);
});
test('five participants rejected', async () => {
  await assert.rejects(valid({participants:[host,guest,id(),id(),id()].map(user=>({user}))}).validate(), /2–4 unique/);
});
test('duplicate participant rejected', async () => {
  await assert.rejects(valid({participants:[{user:host},{user:host}]}).validate(), /2–4 unique/);
});
test('missing host in roster rejected', async () => {
  await assert.rejects(valid({participants:[{user:guest},{user:id()}]}).validate(), /2–4 unique/);
});
test('single participant rejected', async () => {
  await assert.rejects(valid({participants:[{user:host}]}).validate(), /2–4 unique/);
});
test('invalid statuses and negative duration rejected', async () => {
  const call = valid({status:'invalid',duration:-1,participants:[{user:host,status:'invalid'},{user:guest}]});
  await assert.rejects(call.validate(), e => Boolean(e.errors.status && e.errors.duration && e.errors['participants.0.status']));
});
test('future video type accepted; active index declared', async () => {
  await valid({callType:'video'}).validate();
  const index=GroupCall.schema.indexes().find(([,opts])=>opts.name==='one_active_group_call');
  assert.deepEqual(index[0],{group:1}); assert.equal(index[1].unique,true);
  assert.deepEqual(index[1].partialFilterExpression,{status:'active'});
});
