const mongoose = require('mongoose');

// Small-group WebRTC mesh MVP. Includes the host; not the group membership limit.
const MAX_GROUP_CALL_PARTICIPANTS = 4;
const { ObjectId } = mongoose.Schema.Types;

const participantSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  status: {
    type: String,
    enum: ['invited', 'joined', 'declined', 'missed', 'left'],
    default: 'invited',
    required: true,
  },
  invitedAt: { type: Date, default: Date.now, required: true },
  joinedAt: { type: Date, default: null },
  leftAt: { type: Date, default: null },
}, { _id: false });

const groupCallSchema = new mongoose.Schema({
  group: { type: ObjectId, ref: 'Group', required: true },
  host: { type: ObjectId, ref: 'User', required: true },
  callType: { type: String, enum: ['voice', 'video'], default: 'voice', required: true },
  // active means the session is open, including while invitees are ringing.
  status: { type: String, enum: ['active', 'ended', 'cancelled', 'failed'], default: 'active', required: true },
  participants: {
    type: [participantSchema],
    required: true,
    validate: {
      validator: function (rows) {
        if (!Array.isArray(rows) || rows.length < 2 || rows.length > MAX_GROUP_CALL_PARTICIPANTS) return false;
        const ids = rows.map(p => p?.user && String(p.user));
        return ids.every(Boolean) && new Set(ids).size === ids.length && ids.includes(String(this.host));
      },
      message: 'A group call requires 2–4 unique participants, including its host.',
    },
  },
  startedAt: { type: Date, default: Date.now, required: true },
  // Set once when the first invited participant joins; not a media connection measurement.
  connectedAt: { type: Date, default: null },
  endedAt: { type: Date, default: null },
  duration: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
  endedBy: { type: ObjectId, ref: 'User', default: null },
  endReason: {
    type: String,
    enum: ['normal', 'no_answer', 'cancelled', 'disconnected', 'group_removed', 'blocked', 'server_restart', 'network_error', null],
    default: null,
  },
  deletedFor: { type: [{ type: ObjectId, ref: 'User' }], default: [], select: false },
}, { timestamps: true });

// One open session per group, enforced by MongoDB once the index is created.
groupCallSchema.index({ group: 1 }, {
  unique: true,
  partialFilterExpression: { status: 'active' },
  name: 'one_active_group_call',
});
groupCallSchema.index({ group: 1, createdAt: -1, _id: -1 });
groupCallSchema.index({ 'participants.user': 1, createdAt: -1, _id: -1 });
groupCallSchema.index({ status: 1, startedAt: 1 });

const GroupCall = mongoose.model('GroupCall', groupCallSchema);
GroupCall.MAX_PARTICIPANTS = MAX_GROUP_CALL_PARTICIPANTS;
module.exports = GroupCall;
