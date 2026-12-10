const test = require('node:test');
const assert = require('node:assert/strict');
const { limiter, installAfterParsing } = require('../middleware/apiSecurity');

function run(handlers, req) {
  let code = 200, data = null, passed = false;
  const headers = {};
  const res = {
    set(k, v) { headers[k] = v; return this; },
    status(v) { code = v; return this; },
    json(v) { data = v; return this; },
  };
  let i = 0;
  const next = () => {
    if (i === handlers.length) { passed = true; return; }
    handlers[i++](req, res, next);
  };
  next();
  return { code, data, passed, headers };
}
function routes() {
  const result = new Map();
  installAfterParsing({ use() {}, post(path, ...handlers) { result.set(path, handlers); } });
  return result;
}
const req = (ip, phone) => ({ ip, body: { phone }, is: () => true });
const phone = '6000000001';
const login = '/api/auth/login';

test('Login phone limit applies across IPs', () => {
  const handlers = routes().get(login);
  for (let i = 0; i < 10; i++) assert(run(handlers, req(`ip-${i}`, phone)).passed);
  const result = run(handlers, req('another-ip', phone));
  assert.equal(result.code, 429);
  assert.equal(result.passed, false);
  assert.equal(result.data.success, false);
  assert.equal(result.headers['Retry-After'], String(result.data.retryAfter));
  assert(result.data.retryAfter > 0 && result.data.retryAfter <= 900);
});
test('Login IP limit applies across phone numbers', () => {
  const handlers = routes().get(login);
  for (let i = 0; i < 30; i++) assert(run(handlers, req('same-ip', String(6000000000 + i))).passed);
  assert.equal(run(handlers, req('same-ip', '6000000099')).code, 429);
});
test('Other phone and IP remain available', () => {
  const handlers = routes().get(login);
  for (let i = 0; i < 10; i++) run(handlers, req('ip-a', phone));
  assert.equal(run(handlers, req('ip-a', phone)).code, 429);
  assert(run(handlers, req('ip-b', '6000000002')).passed);
});
test('Login limit does not consume OTP or reset route limits', () => {
  const map = routes();
  for (let i = 0; i < 11; i++) run(map.get(login), req('ip-a', phone));
  for (const path of ['/api/otp/send-otp', '/api/otp/verify-otp', '/api/auth/register', '/api/auth/reset-password']) {
    assert(run(map.get(path), req('ip-a', phone)).passed);
  }
});
test('Fixed window expiry and retry countdown', () => {
  let now = 0;
  const handlers = [limiter({ limit: 1, windowMs: 900000, now: () => now })];
  assert(run(handlers, { ip: 'a' }).passed);
  assert.equal(run(handlers, { ip: 'a' }).data.retryAfter, 900);
  now = 899999;
  assert.equal(run(handlers, { ip: 'a' }).data.retryAfter, 1);
  now = 900000;
  assert(run(handlers, { ip: 'a' }).passed);
});
test('Capacity failure returns safe 503 and retry time', () => {
  const handlers = [limiter({ limit: 2, windowMs: 900000, maxKeys: 1, now: () => 0 })];
  assert(run(handlers, { ip: 'a' }).passed);
  const result = run(handlers, { ip: 'b' });
  assert.equal(result.code, 503);
  assert.equal(result.data.retryAfter, 60);
  assert.equal(result.headers['Retry-After'], '60');
  assert.equal(result.passed, false);
});
test('Invalid phone rejected before phone limiter', () => {
  const handlers = routes().get(login);
  assert.equal(run(handlers, req('ip-a', { $ne: 1 })).code, 400);
  assert(run(handlers, req('ip-a', phone)).passed);
});
