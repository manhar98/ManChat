const API_URL = (import.meta.env?.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");
const ID = /^[a-f0-9]{24}$/i;

// Browser decoding is only a local expiry hint. The server verifies the signature.
export function sessionClaims(token) {
  if (typeof token !== "string" || token.length > 4096 || !/^[-\w]+\.[-\w]+\.[-\w]+$/.test(token)) return null;
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const p = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, "=")));
    if (typeof p.id !== "string" || !ID.test(p.id) || !Number.isSafeInteger(p.exp) || p.exp <= 0 || p.exp > Math.floor(Number.MAX_SAFE_INTEGER / 1000)) return null;
    return { id: p.id, expiresAt: p.exp * 1000 };
  } catch { return null; }
}
export function userId(user) {
  const id = user?.id || user?._id;
  return typeof id === "string" && ID.test(id) ? id : null;
}
export function readStoredSession(storage) {
  try {
    const token = storage.getItem("token");
    const user = JSON.parse(storage.getItem("user") || "null");
    const claims = sessionClaims(token);
    return claims && claims.id === userId(user) ? { token, user, expiresAt: claims.expiresAt } : null;
  } catch { return null; }
}
export function clearMatchingSession(storage, token) {
  try {
    if (!token || storage.getItem("token") !== token) return false;
    storage.removeItem("token");
    storage.removeItem("user");
    return true;
  } catch { return false; }
}
export async function checkSession(token, { baseUrl = API_URL, fetchImpl = globalThis.fetch, signal, timeoutMs = 10000 } = {}) {
  const claims = sessionClaims(token);
  if (!claims) return "invalid";
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, timeoutMs);
  try {
    const response = await fetchImpl(`${baseUrl.replace(/\/+$/, "")}/api/auth/session`, {
      method: "GET", headers: { Authorization: `Bearer ${token}` }, cache: "no-store", redirect: "error", signal: controller.signal,
    });
    if (controller.signal.aborted) return "unavailable";
    // Only the dedicated session endpoint determines revocation, not arbitrary API 403s.
    if (response.status === 401 || response.status === 403) {
      const body = await response.json().catch(() => null);
      if (controller.signal.aborted) return "unavailable";
      const expected = response.status === 401 ? "Invalid or expired token; please login again" : "Account or session unavailable; please login again";
      return body?.success === false && body.message === expected ? "invalid" : "unavailable";
    }
    if (!response.ok) return "unavailable";
    const body = await response.json();
    if (controller.signal.aborted) return "unavailable";
    return body?.success === true && body.userId === claims.id ? "valid" : "unavailable";
  } catch { return "unavailable"; }
  finally { clearTimeout(timer); signal?.removeEventListener("abort", abort); }
}
