"use strict";
const MAX_BYTES = 10 * 1024 * 1024;
const MEDIA_TYPES = new Set([
  "audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav",
  "image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "video/webm",
  "application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);
const validId = value => typeof value === "string" && /^[a-f0-9]{24}$/.test(value);
function createNormalMediaGuard({ activeReceiver, isEitherBlocked, voice = false }) {
  return async function normalMediaGuard(req, res, next) {
    res.set("Cache-Control", "no-store");
    const reject = (status, message) => res.status(status).json({ success: false, message });
    const sender = String(req.user?._id || ""), body = req.body, file = req.file;
    if (!validId(sender)) return reject(401, "Please sign in again");
    if (!req.is("multipart/form-data") || !body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).length !== 3 || !["mode", "receiverId", "text"].every(k => Object.hasOwn(body, k)) ||
        body.mode !== (voice ? "normal-voice" : "normal") || !validId(body.receiverId) || body.receiverId === sender ||
        typeof body.text !== "string" || body.text.length > 5000 || (voice && body.text !== "")) return reject(400, "Invalid normal media message");
    if (!file || !Buffer.isBuffer(file.buffer) || !Number.isSafeInteger(file.size) || file.size < 1 ||
        file.size !== file.buffer.length) return reject(400, "Invalid file");
    if (file.size > MAX_BYTES) return reject(413, "Maximum file size is 10 MB");
    const mime = typeof file.mimetype === "string" ? file.mimetype.split(";")[0].trim().toLowerCase() : "";
    if (voice ? mime !== "audio/webm" : !MEDIA_TYPES.has(mime)) return reject(400, "Unsupported normal media type");
    try {
      if (!await activeReceiver(body.receiverId) || await isEitherBlocked(sender, body.receiverId))
        return reject(403, "Contact unavailable for messaging");
    } catch { return reject(503, "Unable to verify contact status"); }
    return next();
  };
}
module.exports = { createNormalMediaGuard };
