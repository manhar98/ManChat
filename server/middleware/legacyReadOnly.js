"use strict";
// No plaintext fallback: reject before uploads, persistence or notifications.
function rejectLegacyWrite(req, res) {
  return res.status(403).json({ success: false, code: "LEGACY_CHAT_READ_ONLY", message: "Legacy chat is read-only. Use the encrypted chat." });
}
module.exports = { rejectLegacyWrite };
