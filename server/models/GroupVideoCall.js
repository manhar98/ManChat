const mongoose = require('mongoose');
const { Schema } = mongoose;

const participantSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['invited', 'joined', 'left', 'declined', 'missed'], default: 'invited' },
  invitedAt: { type: Date, default: Date.now },
  joinedAt: { type: Date, default: null },
  leftAt: { type: Date, default: null }
}, { _id: false });

const schema = new Schema({
  group: { type: Schema.Types.ObjectId, ref: 'Group', required: true },
  host: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  callType: { type: String, enum: ['video'], default: 'video', required: true },
  status: { type: String, enum: ['active', 'ended', 'cancelled', 'failed'], default: 'active' },
  participants: {
    type: [participantSchema], required: true,
    validate: {
      validator: function (rows) {
        const ids = rows.map(p => String(p.user));
        return rows.length >= 2 && rows.length <= 4 &&
          rows.every(p => !!p.user) && new Set(ids).size === ids.length &&
          ids.includes(String(this.host));
      },
      message: 'A video call needs 2–4 unique participants including the host'
    }
  },
  startedAt: { type: Date, default: Date.now },
  connectedAt: { type: Date, default: null },
  endedAt: { type: Date, default: null },
  duration: { type: Number, min: 0, default: 0, validate: Number.isSafeInteger },
  endReason: { type: String, default: null },
  endedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true });

schema.index({ group: 1 }, { unique: true, partialFilterExpression: { status: 'active' } });
schema.index({ group: 1, startedAt: -1 });
schema.index({ 'participants.user': 1, startedAt: -1 });

module.exports = mongoose.models.GroupVideoCall || mongoose.model('GroupVideoCall', schema);
