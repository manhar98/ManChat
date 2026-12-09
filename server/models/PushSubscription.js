const mongoose = require('mongoose');
const { ObjectId } = mongoose.Schema.Types;
const base64url = /^[A-Za-z0-9_-]+$/;
function validEndpoint(value) {
  try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password && !u.hash; }
  catch { return false; }
}
const keys = new mongoose.Schema({
  p256dh: { type: String, required: true, validate: v => base64url.test(v) && Buffer.from(v,'base64url').length === 65 && Buffer.from(v,'base64url')[0] === 4 },
  auth: { type: String, required: true, validate: v => base64url.test(v) && Buffer.from(v,'base64url').length === 16 },
}, { _id: false });
const schema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  endpoint: { type: String, required: true, maxlength: 4096, validate: validEndpoint, select: false },
  keys: { type: keys, required: true, select: false },
  expirationTime: { type: Date, default: null },
  lastSeenAt: { type: Date, default: Date.now },
}, { timestamps: true, toJSON: { transform(doc, ret) { delete ret.endpoint; delete ret.keys; return ret; } } });
// One endpoint belongs to only one account. Future APIs must handle account changes securely.
schema.index({ endpoint: 1 }, { unique: true });
schema.index({ user: 1, lastSeenAt: -1 });
schema.index({ expirationTime: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('PushSubscription', schema);
