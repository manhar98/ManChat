"use strict";

// Ownership requests may only go to a server-configured homeserver.
function ownershipConfig(env = process.env) {
  const production = env.NODE_ENV === "production";
  if (production && (!env.MATRIX_BASE_URL || !env.MATRIX_SERVER_NAME)) {
    throw Error("Matrix production configuration missing");
  }
  const raw = env.MATRIX_BASE_URL || "http://127.0.0.1:8008";
  let base;
  try {
    base = new URL(raw);
  } catch {
    throw Error('Unsafe Matrix base URL configuration');
  }
  if (
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    ![base.origin, base.origin + "/"].includes(raw) ||
    !(
      base.protocol === "https:" ||
      (!production &&
        base.protocol === "http:" &&
        ["127.0.0.1", "localhost"].includes(base.hostname))
    )
  ) {
    throw Error('Unsafe Matrix base URL configuration');
  }
  const serverName = env.MATRIX_SERVER_NAME || "manchat.test";
  if (!/^[a-zA-Z0-9.-]+(?::[0-9]+)?$/.test(serverName))
    throw Error("Invalid Matrix server name");
  return { origin: base.origin, serverName };
}

async function verifyOwnership(
  token,
  request = globalThis.fetch,
  env = process.env,
) {
  if (typeof token !== "string" || !/^[!-~]{1,4096}$/.test(token))
    throw Error("Invalid Matrix credential");
  const { origin, serverName } = ownershipConfig(env);
  const response = await request(origin + "/_matrix/client/v3/account/whoami", {
    headers: { Authorization: "Bearer " + token },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw Error("Matrix credential rejected");
  const data = await response.json();
  if (data?.is_guest !== false && data?.is_guest !== undefined)
    throw Error("Guest not allowed");
  const id = data?.user_id;
  if (
    typeof id !== "string" ||
    !/^@[a-z0-9._=/-]+:[a-zA-Z0-9.:-]+$/.test(id) ||
    id.slice(id.indexOf(":") + 1) !== serverName ||
    typeof data.device_id !== "string" ||
    !data.device_id.trim() ||
    data.device_id.length > 255
  ) {
    throw Error("Unsupported Matrix identity");
  }
  return id;
}
module.exports = { verifyOwnership, ownershipConfig };
