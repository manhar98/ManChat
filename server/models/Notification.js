const mongoose = require('mongoose');
const { ObjectId } = mongoose.Schema.Types;
const schema = new mongoose.Schema({
  recipient: { type: ObjectId, ref: 'User', required: true, immutable: true },
  sender: { type: ObjectId, ref: 'User', default: null },
  type: { type: String, required: true, enum: ['personal_message','group_message','voice_call','video_call','group_voice_call','group_video_call','missed_call'] },
  group: { type: ObjectId, ref: 'Group', default: null },
  eventKey: { type: String, required: true, trim: true, maxlength: 200, immutable: true },
  readAt: { type: Date, default: null },
}, { timestamps: true, toJSON: { virtuals: true } });
// Store metadata only; resolve permitted content later on the server.
schema.virtual('isRead').get(function () { return this.readAt != null; });
schema.path('group').validate(function (value) {
  return !['group_message','group_voice_call','group_video_call'].includes(this.type) || value != null;
}, 'Group notifications require a group ID');
schema.index({ recipient: 1, eventKey: 1 }, { unique: true });
schema.index({ recipient: 1, createdAt: -1, _id: -1 });
schema.index({ recipient: 1, readAt: 1, createdAt: -1 });
module.exports = mongoose.model('Notification', schema);
