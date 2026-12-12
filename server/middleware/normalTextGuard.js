"use strict";
const validId = value => typeof value === "string" && /^[a-f0-9]{24}$/.test(value);
function createNormalTextGuard({ activeReceiver, isEitherBlocked }) {
  return async function normalTextGuard(req, res, next) {
    const reject = (status, message) => res.status(status).json({ success: false, message });
    res.set("Cache-Control", "no-store");
    const sender = String(req.user?._id || ""), body = req.body;
    if (!validId(sender)) return reject(401, "Please sign in again");
    if (!req.is("application/json") || !body || Array.isArray(body) ||
      typeof body !== "object" || ![3, 4].includes(Object.keys(body).length) ||
      (Object.keys(body).length === 4 && !Object.hasOwn(body, "replyTo")) ||
      (Object.hasOwn(body,"replyTo") && !validId(body.replyTo)) ||
      !["mode", "receiverId", "text"].every(k => Object.hasOwn(body,k)) ||
      body.mode !== "normal" || !validId(body.receiverId) || body.receiverId === sender ||
      typeof body.text !== "string" || !body.text.trim() || body.text.length > 5000) {
      return reject(400, "Invalid normal text message");
    }
    try {
      if (!await activeReceiver(body.receiverId) || await isEitherBlocked(sender, body.receiverId)) {
        return reject(403, "Contact unavailable for messaging");
      }
    } catch { return reject(503, "Unable to verify contact status"); }
    return next();
  };
}
module.exports = { createNormalTextGuard };
