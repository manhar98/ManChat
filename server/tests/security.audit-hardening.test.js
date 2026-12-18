'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const apiSecurity = require('../middleware/apiSecurity');
const { hidePrivateContactInfo } = require('../utils/contactPrivacy');
const fetchCloudinaryMedia = require('../utils/fetchCloudinaryMedia');

function mockRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    body: null,
    set(k, v) { headers[k] = v; return this; },
    setHeader(k, v) { headers[k] = v; return this; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

test('apiSecurity.install adds HSTS, CSP, and Permissions-Policy headers', () => {
  const middlewares = [];
  const app = {
    disable() {},
    use(...args) { middlewares.push(args); },
  };
  apiSecurity.install(app, 'https://manchat.example');
  const headerMw = middlewares[0][0];
  const res = mockRes();
  let nextCalled = false;
  headerMw({}, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
  assert.match(res.headers['Strict-Transport-Security'], /max-age=63072000/);
  assert.equal(res.headers['Content-Security-Policy'], "default-src 'none'; frame-ancestors 'none'");
  assert.equal(res.headers['Permissions-Policy'], 'camera=(), microphone=(), geolocation=()');
});

test('hidePrivateContactInfo clears phone alongside profile details for blocked users', () => {
  const blocked = new Set(['507f1f77bcf86cd799439011']);
  const masked = hidePrivateContactInfo({
    _id: '507f1f77bcf86cd799439011',
    name: 'Test',
    phone: '9876543210',
    profilePicture: 'https://img.example/a.png',
    isOnline: true,
    lastSeen: new Date(),
    about: 'Hi',
  }, blocked);
  assert.equal(masked.phone, '');
  assert.equal(masked.profilePicture, '');
  assert.equal(masked.isOnline, false);
  assert.equal(masked.lastSeen, null);
  assert.equal(masked.about, '');
});

test('readBoundedMedia rejects oversized declared and streamed responses', async () => {
  await assert.rejects(
    () => fetchCloudinaryMedia.readBoundedMedia({
      headers: { get: () => '99999999' },
      body: { cancel: async () => {} },
    }, 1024),
    (err) => err.statusCode === 502,
  );
  let i = 0;
  await assert.rejects(
    () => fetchCloudinaryMedia.readBoundedMedia({
      headers: { get: () => null },
      body: {
        getReader: () => ({
          read: async () => (i++ < 3 ? { done: false, value: new Uint8Array(500) } : { done: true }),
          cancel: async () => {},
          releaseLock() {},
        }),
      },
    }, 1024),
    (err) => err.statusCode === 502,
  );
});

test('userController blocks partial phone enumeration and masks phone on name search', async () => {
  let queries = [];
  const sample = [{ _id: '507f1f77bcf86cd799439012', name: 'Aarav', phone: '9876543210', profilePicture: '', about: '' }];
  const mocks = {
    '../models/User': {
      find(q) {
        queries.push(q);
        return { select: () => ({ limit: () => ({ lean: async () => sample }) }) };
      },
    },
    '../utils/contactPrivacy': {
      getBlockedContactIds: async () => new Set(),
      hidePrivateContactInfo,
    },
  };
  const mod = { exports: {} };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '../controllers/userController.js'), 'utf8'),
    { module: mod, require: (n) => mocks[n], console: { error() {} } },
  );
  const resShort = mockRes();
  await mod.exports.searchUsers({ query: { search: '9' }, user: { _id: 'a'.repeat(24) }, app: { get: () => null } }, resShort);
  assert.equal(resShort.statusCode, 200);
  assert.equal(resShort.body.users.length, 0);
  assert.equal(queries.length, 0);

  const resName = mockRes();
  await mod.exports.searchUsers({ query: { search: 'Aar' }, user: { _id: 'a'.repeat(24) }, app: { get: () => null } }, resName);
  assert.equal(resName.statusCode, 200);
  assert.equal(queries[0].name.$regex, 'Aar');
  assert.equal(queries[0].$or, undefined);
  assert.equal(resName.body.users[0].phone, '');

  const resPhone = mockRes();
  await mod.exports.searchUsers({ query: { search: '9876543210' }, user: { _id: 'a'.repeat(24) }, app: { get: () => null } }, resPhone);
  assert.equal(resPhone.statusCode, 200);
  assert.equal(queries[1].phone, '9876543210');
  assert.equal(resPhone.body.users[0].phone, '9876543210');
});

test('profileController sanitizes unexpected upload and delete errors', async () => {
  const mocks = {
    '../config/cloudinary': { uploader: { upload: async () => { throw Object.assign(new Error('secret cloudinary trace'), { http_code: 401 }); } } },
    '../models/User': { findById: async () => ({ _id: 'a'.repeat(24) }) },
  };
  const mod = { exports: {} };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '../controllers/profileController.js'), 'utf8'),
    { module: mod, require: (n) => mocks[n], console: { error() {}, log() {} }, Buffer },
  );
  const res = mockRes();
  await mod.exports.uploadProfilePhoto({ file: { mimetype: 'image/png', buffer: Buffer.from('x') }, user: { _id: 'a'.repeat(24) } }, res);
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, 'Profile photo upload failed');
  assert.equal(res.body.http_code, undefined);
});
