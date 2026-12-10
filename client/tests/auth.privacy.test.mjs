import test from 'node:test';
import assert from 'node:assert/strict';
import { safeAuthError } from '../src/utils/authPrivacy.mjs';
const e = (purpose, status, message) => safeAuthError(purpose, status, { success: false, message });
test('registration invalid grant and unknown server text have same public response', () => {
  assert.equal(e('register',400,'Verify a new OTP before registration').message,e('register',400,'private db details').message);
});
test('verified duplicate registration retains useful guidance', () => {
  assert.match(e('register',400,'Mobile number already registered').message,/log in or reset/);
});
test('reset missing account and invalid grant have same public response at 400', () => {
  assert.equal(e('reset-password',400,'User not found').message,e('reset-password',400,'Verify a new OTP before resetting password').message);
});
test('Matrix confirmation message preserved without arbitrary recovery details', () => {
  assert.match(e('reset-password',400,'Invalid Matrix recovery confirmation or password').message,/Matrix recovery/);
  assert.doesNotMatch(e('reset-password',400,'Matrix secret password').message,/secret/);
});
test('rate limit message ignores server internals', () => {
  for (const purpose of ['register','reset-password']) assert.equal(e(purpose,429,'private').message,'Too many requests. Please wait before retrying.');
});
test('database error never shown', () => {
  for (const status of [500,503]) assert.doesNotMatch(e('register',status,'MongoServerError: private data').message,/MongoServerError|private/);
});
test('unexpected response and malformed body safe', () => {
  for (const body of [null,{}, {success:true,message:'Mobile number already registered'}]) assert.doesNotMatch(safeAuthError('register',400,body).message,/already registered/);
});
test('conflict prompts new OTP; invalid purpose rejected', () => {
  assert.match(e('reset-password',409,'secret').message,/new OTP/);
  assert.throws(()=>safeAuthError('other',400,{}));
});
