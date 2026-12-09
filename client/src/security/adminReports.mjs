export async function reportRequest({
  api,
  accountId,
  admin = false,
  path = "",
  body,
  signal,
  fetcher = globalThis.fetch,
  storage = globalThis.localStorage,
}) {
  const token = storage.getItem("token");
  if (!token || !accountId) throw Error("Sign in again");
  const r = await fetcher(`${api}/api/${admin ? "admin/" : ""}reports${path}`, {
    method: body ? (admin ? "PATCH" : "POST") : "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal,
  });
  if (!r.ok)
    throw Error(`Request rejected (${r.status}). Refresh before retrying.`);
  const d = await r.json();
  if (
    signal?.aborted ||
    storage.getItem("token") !== token ||
    d.success !== true ||
    d.accountId !== String(accountId)
  )
    throw Error("Session changed");
  return d;
}
