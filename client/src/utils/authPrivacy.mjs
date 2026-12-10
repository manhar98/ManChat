// Only known public API messages may be shown. Never display arbitrary server text.
export function safeAuthError(purpose, status, body) {
  const register = purpose === 'register';
  const reset = purpose === 'reset-password';
  if (!register && !reset) throw new Error('Invalid authentication purpose');
  let message = register ? 'Registration failed. Please try again.' : 'Password reset failed. Please try again.';
  if (status === 429) message = 'Too many requests. Please wait before retrying.';
  else if (status >= 500 && status <= 599) message = 'ManChat is temporarily unavailable. Please try again later.';
  else if (status === 409) message = 'Request changed or expired. Request a new OTP.';
  else if (status === 400) {
    const text = body?.success === false ? body.message : null;
    if (register && text === 'Mobile number already registered') {
      // Server may disclose this only after consuming a valid ownership grant.
      message = 'Mobile number already registered. Please log in or reset your password.';
    } else if (reset && text === 'Invalid Matrix recovery confirmation or password') {
      message = 'Invalid Matrix recovery confirmation or password.';
    } else if (text === 'Password must be at least 10 characters and at most 72 UTF-8 bytes') {
      message = text + '.';
    } else {
      // Includes missing account, invalid or replayed grant, and unexpected messages.
      message = 'Unable to complete this request. Verify a new OTP and try again.';
    }
  }
  return Object.assign(new Error(message), { safeAuthMessage: message, status });
}
