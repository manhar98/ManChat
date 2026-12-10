export const RESEND_SECONDS = 60;
export const OTP_SECONDS = 300;
export const GRANT_SECONDS = 300;

export function remainingSeconds(deadline, now = Date.now()) {
  if (!Number.isFinite(deadline) || !Number.isFinite(now)) return 0;
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

export function formatCountdown(seconds) {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return (
    String(Math.floor(total / 60)).padStart(2, "0") +
    ":" +
    String(total % 60).padStart(2, "0")
  );
}

export function getRetrySeconds(error) {
  return Number.isSafeInteger(error?.retryAfter) && error.retryAfter > 0
    ? error.retryAfter
    : RESEND_SECONDS;
}

// Memory only: survives component remounts, not a full browser reload.
// No OTP or verification token is stored here.
export function createCooldownStore() {
  const deadlines = new Map();
  function prune(now) {
    for (const [key, until] of deadlines) {
      if (until <= now) deadlines.delete(key);
    }
  }
  function keyOf(phone, purpose, action) {
    return `${purpose}:${phone}:${action}`;
  }
  function get(phone, purpose, action, now = Date.now()) {
    prune(now);
    return deadlines.get(keyOf(phone, purpose, action)) || 0;
  }
  function extend(phone, purpose, action, seconds, now = Date.now()) {
    const previous = get(phone, purpose, action, now);
    if (!Number.isFinite(seconds) || seconds <= 0) return previous;
    const until = Math.max(previous, now + seconds * 1000);
    if (!Number.isSafeInteger(until)) return previous;
    deadlines.set(keyOf(phone, purpose, action), until);
    return until;
  }
  return { get, extend };
}

export const otpCooldowns = createCooldownStore();
