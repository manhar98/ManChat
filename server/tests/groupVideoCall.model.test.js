const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const GroupVideoCall = require('../models/GroupVideoCall');
const id = () => new mongoose.Types.ObjectId();
const make = (n = 2) => {
  const host = id();
  return { group: id(), host, participants: [{ user: host, status: 'joined' }, ...Array.from({ length: n - 1 }, () => ({ user: id() }))] };
};
test('valid two-person video call', async () => { const d = new GroupVideoCall(make()); await d.validate(); assert.equal(d.callType, 'video'); });
test('four participants accepted', async () => { await new GroupVideoCall(make(4)).validate(); });
test('five participants rejected', async () => { await assert.rejects(new GroupVideoCall(make(5)).validate(), err => Boolean(err?.errors?.participants)); });
test('one participant rejected', async () => { await assert.rejects(new GroupVideoCall(make(1)).validate(), err => Boolean(err?.errors?.participants)); });
test('duplicate participant rejected', async () => { const d = make(); d.participants[1].user = d.host; await assert.rejects(new GroupVideoCall(d).validate(), err => Boolean(err?.errors?.participants)); });
test('missing host in participant list rejected', async () => { const d = make(); d.host = id(); await assert.rejects(new GroupVideoCall(d).validate(), err => Boolean(err?.errors?.participants)); });
test('voice type rejected', async () => { await assert.rejects(new GroupVideoCall({ ...make(), callType: 'voice' }).validate(), err => Boolean(err?.errors?.callType)); });
test('negative duration rejected', async () => { await assert.rejects(new GroupVideoCall({ ...make(), duration: -1 }).validate(), err => Boolean(err?.errors?.duration)); });
