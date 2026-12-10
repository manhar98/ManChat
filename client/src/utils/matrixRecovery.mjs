// Matrix recovery is optional. The server remains the authority.
export function matrixRecoveryFields({ enabled, confirmed, matrixPassword, password }) {
  if (!enabled) return {};
  if (confirmed !== true || typeof matrixPassword !== "string" ||
      matrixPassword.length < 12 || new TextEncoder().encode(matrixPassword).length > 72 ||
      matrixPassword.includes("\0") || matrixPassword === password) {
    throw new Error("Choose a separate Matrix password (12+ characters, max 72 UTF-8 bytes, no NUL) and confirm recovery risk.");
  }
  return { matrixAction: "reset", matrixPassword, matrixConfirmation: "REVOKE_MATRIX_DEVICES" };
}

export function matrixRecoveryMessage(status, requested) {
  if (!requested && (status === "not_requested" || status === "not-requested")) {
    return "Password reset successfully. Login with your new password. Matrix password unchanged.";
  }
  if (requested) {
    if (status === "completed") return "Both passwords reset; Matrix devices logged out. Recover encryption keys on next login.";
    if (status === "unconfirmed") return "ManChat password reset; Matrix reset unconfirmed. Contact administrator before retrying.";
    if (status === "not_linked") return "ManChat password reset; no Matrix account linked.";
  }
  return "ManChat password reset successful. Matrix recovery status is unavailable. Check linked sessions before retrying Matrix recovery.";
}

// Destructive recovery is a local development pilot only.
// Vite production builds must never opt in, including local previews.
export function matrixRecoveryAllowed({ dev, hostname } = {}) {
  return dev === true && ["localhost", "127.0.0.1", "[::1]", "::1"].includes(hostname);
}

export function matrixRecoveryRequest(environment, input = {}) {
  const requested = matrixRecoveryAllowed(environment) && input.enabled === true;
  return { requested, fields: requested ? matrixRecoveryFields(input) : {} };
}
