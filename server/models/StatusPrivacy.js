const mongoose = require('mongoose');

// One preference document per user, without changing the existing User model.
const statusPrivacySchema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  privacy: { type: String, enum: ['contacts', 'except', 'only'], default: 'contacts', required: true },
  excludedUsers: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: [] },
  allowedUsers: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: [] },
}, { timestamps: true });

module.exports = mongoose.model('StatusPrivacy', statusPrivacySchema);
