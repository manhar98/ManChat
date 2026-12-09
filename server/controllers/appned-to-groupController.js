// STEP 10: Append this block AFTER the existing module.exports.
// Existing imports required: mongoose, Group, GroupMessage.

const GROUP_EDIT_WINDOW = 15 * 60 * 1000;
const GROUP_DELETE_WINDOW = 24 * 60 * 60 * 1000;
const GROUP_REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

// null = no reply; undefined = invalid/inaccessible reply.
async function resolveGroupReplyId(group, userId, replyTo) {
  if (replyTo == null || replyTo === "") return null;
  if (typeof replyTo !== "string" || !mongoose.isValidObjectId(replyTo)) {
    return undefined;
  }
  const member = group.members.find(m => String(m.user) === String(userId));
  if (!member) return undefined;
  const target = await GroupMessage.exists({
    _id: replyTo,
    group: group._id,
    createdAt: { $gte: member.joinedAt },
    deletedFor: { $ne: userId },
    isDeletedForEveryone: { $ne: true },
  });
  return target ? target._id : undefined;
}

// Each action requires current membership and access to the message.
function withGroupMessageAction(handler) {
  return async (req, res) => {
    try {
      const { groupId, messageId } = req.params;
      const userId = new mongoose.Types.ObjectId(String(req.user._id));
      if (!mongoose.isValidObjectId(groupId) || !mongoose.isValidObjectId(messageId)) {
        return res.status(400).json({ success: false, message: "Invalid group or message ID" });
      }
      const group = await Group.findOne({
        _id: groupId, isActive: true, "members.user": userId,
      }).lean();
      if (!group) {
        return res.status(404).json({ success: false, message: "Group not found or access denied" });
      }
      const member = group.members.find(m => String(m.user) === String(userId));
      const filter = {
        _id: messageId,
        group: groupId,
        createdAt: { $gte: member.joinedAt },
        deletedFor: { $ne: userId },
      };
      const message = await GroupMessage.findOne(filter).lean();
      if (!message) {
        return res.status(404).json({ success: false, message: "Message not found or access denied" });
      }
      return await handler(req, res, { userId, group, member, filter, message });
    } catch (error) {
      console.error("Group Message Action Error:", error);
      return res.status(500).json({ success: false, message: "Group message action failed" });
    }
  };
}

async function emitGroupMessageChange(req, event, message, fields) {
  try {
    const io = req.app.get("io");
    if (!io) return;
    const group = await Group.findOne({ _id: message.group, isActive: true })
      .select("members").lean();
    if (!group) return;
    const hidden = new Set((message.deletedFor || []).map(String));
    const payload = { groupId: message.group, messageId: message._id, ...fields };
    for (const member of group.members) {
      if (new Date(member.joinedAt) <= new Date(message.createdAt) && !hidden.has(String(member.user))) {
        io.to(String(member.user)).emit(event, payload);
      }
    }
  } catch (error) {
    console.error("Group Message Notification Error:", error);
  }
}

function groupActionConflict(res) {
  return res.status(409).json({ success: false, message: "Message changed or is no longer available. Please refresh." });
}

// REACTION: same emoji removes it; different emoji replaces it.
const reactToGroupMessage = withGroupMessageAction(async (req, res, ctx) => {
  const { emoji } = req.body || {};
  if (!GROUP_REACTION_EMOJIS.includes(emoji)) {
    return res.status(400).json({ success: false, message: "Invalid emoji" });
  }
  const { filter, userId } = ctx;
  const updated = await GroupMessage.findOneAndUpdate(
    { ...filter, isDeletedForEveryone: { $ne: true } },
    [{ $set: { reactions: { $let: {
      vars: { existing: { $ifNull: ["$reactions", []] } },
      in: { $let: {
        vars: { others: { $filter: { input: "$$existing", as: "r", cond: { $ne: ["$$r.user", userId] } } } },
        in: { $cond: [
          { $gt: [{ $size: { $filter: { input: "$$existing", as: "r", cond: { $and: [
            { $eq: ["$$r.user", userId] }, { $eq: ["$$r.emoji", emoji] },
          ] } } } }, 0] },
          "$$others",
          { $concatArrays: ["$$others", [{ _id: new mongoose.Types.ObjectId(), user: userId, emoji, reactedAt: new Date() }]] },
        ] },
      } },
    } } } }],
    { updatePipeline: true, returnDocument: "after" }
  ).lean();
  if (!updated) return groupActionConflict(res);
  const data = { reactions: updated.reactions };
  await emitGroupMessageChange(req, "group_message_reaction", updated, data);
  return res.json({ success: true, data: { messageId: updated._id, ...data } });
});

// EDIT: sender only, text messages only, within 15 minutes.
const editGroupMessage = withGroupMessageAction(async (req, res, ctx) => {
  const { text } = req.body || {};
  if (typeof text !== "string" || !text.trim() || text.trim().length > 5000) {
    return res.status(400).json({ success: false, message: "Invalid message text" });
  }
  if (String(ctx.message.sender) !== String(ctx.userId)) {
    return res.status(403).json({ success: false, message: "Only the sender can edit this message" });
  }
  if (ctx.message.messageType !== "text" || ctx.message.isDeletedForEveryone) {
    return res.status(400).json({ success: false, message: "Only active text messages can be edited" });
  }
  const cutoff = new Date(Date.now() - GROUP_EDIT_WINDOW);
  const updated = await GroupMessage.findOneAndUpdate(
    { ...ctx.filter, sender: ctx.userId, messageType: "text", isDeletedForEveryone: { $ne: true },
      $and: [{ createdAt: { $gte: cutoff } }] },
    { $set: { text: text.trim(), isEdited: true, editedAt: new Date() } },
    { returnDocument: "after", runValidators: true }
  ).lean();
  if (!updated) return res.status(409).json({ success: false, message: "Edit time expired or message changed" });
  const data = { text: updated.text, isEdited: true, editedAt: updated.editedAt };
  await emitGroupMessageChange(req, "group_message_edited", updated, data);
  return res.json({ success: true, data: { messageId: updated._id, ...data } });
});

// DELETE FOR ME: hide from only this member, including deleted tombstones.
const deleteGroupMessageForMe = withGroupMessageAction(async (req, res, ctx) => {
  const updated = await GroupMessage.findOneAndUpdate(
    ctx.filter, { $addToSet: { deletedFor: ctx.userId } }, { returnDocument: "after" }
  ).lean();
  if (!updated) return groupActionConflict(res);
  const data = { groupId: updated.group, messageId: updated._id };
  req.app.get("io")?.to(String(ctx.userId)).emit("group_message_deleted_for_me", data);
  return res.json({ success: true, data });
});

// DELETE FOR EVERYONE: sender only, within 24 hours.
const deleteGroupMessageForEveryone = withGroupMessageAction(async (req, res, ctx) => {
  if (String(ctx.message.sender) !== String(ctx.userId) || ctx.message.messageType === "system") {
    return res.status(403).json({ success: false, message: "Only the sender can delete this message for everyone" });
  }
  const cutoff = new Date(Date.now() - GROUP_DELETE_WINDOW);
  const updated = await GroupMessage.findOneAndUpdate(
    { ...ctx.filter, sender: ctx.userId, isDeletedForEveryone: { $ne: true },
      messageType: { $ne: "system" }, $and: [{ createdAt: { $gte: cutoff } }] },
    { $set: { text: "This message was deleted", attachment: null, replyTo: null,
      reactions: [], starredBy: [], isVoiceMessage: false, duration: 0,
      isDeletedForEveryone: true, deletedAt: new Date() } },
    { returnDocument: "after", runValidators: true }
  ).lean();
  if (!updated) return res.status(409).json({ success: false, message: "Delete time expired or message changed" });
  // Media endpoint denies deleted messages; asset garbage collection is separate.
  const data = { text: updated.text, attachment: null, replyTo: null, reactions: [],
    isVoiceMessage: false, duration: 0, isDeletedForEveryone: true, deletedAt: updated.deletedAt };
  await emitGroupMessageChange(req, "group_message_deleted_for_everyone", updated, data);
  return res.json({ success: true, data: { messageId: updated._id, ...data } });
});

// Extend existing exports; do not replace previous controller exports.
Object.assign(module.exports, {
  reactToGroupMessage,
  editGroupMessage,
  deleteGroupMessageForMe,
  deleteGroupMessageForEveryone,
});
