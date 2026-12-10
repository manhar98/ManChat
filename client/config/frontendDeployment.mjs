// Validate build-time public settings. Never print their values.
export function validateFrontendBuild(env) {
  for (const key of Object.keys(env)) {
    if (/^VITE_.*(?:SECRET|ADMIN_TOKEN|PRIVATE_KEY|PASSWORD|MONGO_URI|AUTH_KEY|ACCESS_TOKEN|WIDGET_TOKEN)/i.test(key)) {
      throw new Error('Forbidden client environment variable: ' + key);
    }
  }
  const raw = env.VITE_API_URL;
  let url;
  try { url = new URL(raw); } catch { throw new Error('VITE_API_URL must be an explicit HTTPS origin'); }
  if (typeof raw !== 'string' || raw !== url.origin || url.protocol !== 'https:' ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*$/i.test(url.hostname) ||
      /(?:^|\.)(?:localhost|local)$/i.test(url.hostname)) {
    throw new Error('VITE_API_URL must be an explicit HTTPS origin with a DNS hostname');
  }
  return url.origin;
}
