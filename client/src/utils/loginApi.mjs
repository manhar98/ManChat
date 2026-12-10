import { sessionClaims, userId } from './authSession.mjs';
const API_URL = (import.meta.env?.VITE_API_URL || 'http://localhost:5000').replace(/\/+$/, '');
const MAX_RETRY = 86400;
const error = (message, status = 0, retryAfter = 0) => Object.assign(new Error(message), { status, retryAfter });
export function validateLogin(phone, password) {
  if (typeof phone !== 'string' || !/^\d{10}$/.test(phone)) return 'Enter a valid 10 digit mobile number.';
  if (typeof password !== 'string' || !password || new TextEncoder().encode(password).length > 72) return 'Enter a valid password (maximum 72 UTF-8 bytes).';
  return '';
}
export function retrySeconds(response, data, now = Date.now()) {
  const header = response.headers?.get('Retry-After');
  let h = 0;
  if (header && /^\d+$/.test(header)) h = Number(header);
  else if (header) h = Math.ceil((Date.parse(header) - now) / 1000);
  const valid = n => Number.isSafeInteger(n) && n > 0 ? Math.min(n, MAX_RETRY) : 0;
  return Math.max(valid(h), valid(data?.retryAfter));
}
export function createLoginCooldown(now = Date.now) {
  let deadline = 0;
  return {
    extend(seconds) { if (Number.isSafeInteger(seconds) && seconds > 0) deadline = Math.max(deadline, now() + Math.min(seconds, MAX_RETRY) * 1000); },
    remaining() { return Math.max(0, Math.ceil((deadline - now()) / 1000)); },
  };
}
// Intentionally tab-wide: a 429 may be IP-based or phone-based.
export const loginCooldown = createLoginCooldown();
export function formatCountdown(seconds) {
  const n = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
}
export function createLoginApi({ baseUrl = API_URL, fetchImpl = globalThis.fetch, timeoutMs = 20000, now = Date.now } = {}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2147483647) throw new Error('Invalid login timeout');
  return async function login(phone, password, { signal } = {}) {
    const invalid = validateLogin(phone, password);
    if (invalid) throw error(invalid, 400);
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, timeoutMs);
    let response, data;
    try {
      if (controller.signal.aborted) throw new Error('Cancelled');
      response = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}/api/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, password }),
        cache: 'no-store', redirect: 'error', signal: controller.signal,
      });
      data = await response.json().catch(() => null);
      if (controller.signal.aborted) throw new Error('Aborted');
    } catch {
      if (signal?.aborted) throw error('Login cancelled.');
      if (controller.signal.aborted) throw error('Login request timed out. Please try again.');
      throw error('Unable to connect to ManChat. Check your connection and try again.');
    } finally {
      clearTimeout(timer); signal?.removeEventListener('abort', abort);
    }
    if (response.status === 429) throw error('Too many login requests. Please wait before retrying.', 429, retrySeconds(response, data, now()) || 60);
    if (response.status === 503) throw error('ManChat is temporarily unavailable. Please try again later.', 503, retrySeconds(response, data, now()));
    if (response.status === 401) throw error('Invalid phone number or password.', 401);
    if (response.status === 403) {
      const message = data?.message === 'Your account is blocked' ? 'Your account is blocked.' : data?.message === 'Please verify your mobile number first' ? 'Please verify your mobile number first.' : 'Login is not permitted.';
      throw error(message, 403);
    }
    if (!response.ok) throw error(response.status === 400 ? 'Invalid login details.' : 'Login failed. Please try again later.', response.status);
    const claims = sessionClaims(data?.token);
    if (data?.success !== true || !claims || claims.id !== userId(data.user) || claims.expiresAt <= now() || data.user.phone !== phone || data.user.isPhoneVerified !== true) throw error('Invalid login response. Please try again.');
    // The App still checks the signed JWT on the server before opening Profile.
    return { token: data.token, user: data.user };
  };
}
export const login = createLoginApi();
export function saveLogin(storage, { token, user }) {
  try {
    storage.setItem('user', JSON.stringify(user));
    storage.setItem('token', token);
  } catch {
    // Best effort rollback of this attempted session only.
    try { if (storage.getItem('token') === token) storage.removeItem('token'); if (storage.getItem('user') === JSON.stringify(user)) storage.removeItem('user'); } catch { /* storage unavailable */ }
    throw error('Unable to save your login session. Check browser storage settings.');
  }
}
