const fetchCloudinaryMedia = require('../utils/fetchCloudinaryMedia');
const mongoose = require('mongoose');
const Status = require('../models/Status');
const StatusPrivacy = require('../models/StatusPrivacy');
const User = require('../models/User');
const Message = require('../models/Message');
const cloudinary = require('../config/cloudinary');
const uploadMedia = require('../utils/uploadMedia');

const STATUS_DURATION = 24 * 60 * 60 * 1000;
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const FONT_STYLES = ['normal', 'bold', 'italic', 'serif', 'monospace'];
const PRIVACY_TYPES = ['contacts', 'except', 'only'];
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const validId = id => typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id);
const fail = (statusCode, message) => { throw Object.assign(new Error(message), { statusCode }); };
const wrap = fn => async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    return await fn(req, res);
  } catch (error) {
    console.error('Status API Error:', error.message);
    const code = [400, 403, 404, 413, 415].includes(error.statusCode) ? error.statusCode : 500;
    return res.status(code).json({ success: false, message: code === 500 ? 'Status operation failed' : error.message });
  }
};

// Contacts must have exchanged messages in both directions; exclude blocks.
async function getStatusContactIds(currentUserId) {
  const [sentTo, receivedFrom, currentUser] = await Promise.all([
    Message.distinct('receiver', { sender: currentUserId }),
    Message.distinct('sender', { receiver: currentUserId }),
    User.findById(currentUserId).select({ _id: 1, blockedUsers: 1 }).lean(),
  ]);
  if (!currentUser) fail(403, 'Account unavailable');
  const received = new Set(receivedFrom.map(String));
  const blocked = new Set((currentUser.blockedUsers || []).map(m => String(m.user)));
  const ids = sentTo.map(String).filter(id => received.has(id) && !blocked.has(id) && id !== String(currentUserId));
  const contacts = await User.find({ _id: { $in: ids }, isBlocked: { $ne: true }, isPhoneVerified: true, 'blockedUsers.user': { $ne: currentUserId } }).select('_id').lean();
  return contacts.map(u => String(u._id));
}

// A single status only needs to check its owner, not enumerate all contacts.
// Keep both-way message exchange, verified account and both-way block rules.
async function isEligibleStatusContact(viewerId, ownerId) {
  const [viewer, owner, sent, received] = await Promise.all([
    User.exists({ _id: viewerId, 'blockedUsers.user': { $ne: ownerId } }),
    User.exists({ _id: ownerId, isBlocked: { $ne: true }, isPhoneVerified: true,
      'blockedUsers.user': { $ne: viewerId } }),
    Message.exists({ sender: viewerId, receiver: ownerId }),
    Message.exists({ sender: ownerId, receiver: viewerId }),
  ]);
  return Boolean(viewer && owner && sent && received);
}

// Accept JSON arrays for text and JSON-encoded arrays for multipart uploads.
function parseUserList(value = []) {
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { fail(400, 'Invalid privacy contacts JSON'); }
  }
  if (!Array.isArray(value) || value.length > 256 || !value.every(validId)) fail(400, 'Invalid privacy contacts');
  return [...new Set(value.map(id => id.toLowerCase()))];
}
async function validatePrivacy(body, currentUserId) {
  const { privacy = 'contacts' } = body;
  if (!PRIVACY_TYPES.includes(privacy)) fail(400, 'Invalid privacy setting');
  const excluded = parseUserList(body.excludedUsers);
  const allowed = parseUserList(body.allowedUsers);
  const selected = privacy === 'except' ? excluded : privacy === 'only' ? allowed : [];
  if (privacy === 'only' && !selected.length) fail(400, 'Select at least one contact');
  if (selected.length) {
    const contacts = new Set(await getStatusContactIds(currentUserId));
    if (selected.some(id => !contacts.has(id))) fail(400, 'Select available contacts only');
  }
  return { privacy, excludedUsers: privacy === 'except' ? selected : [], allowedUsers: privacy === 'only' ? selected : [] };
}
// Saved preferences affect new posts only. Existing posts keep their own policy.
const defaultPrivacy = () => ({ privacy: 'contacts', excludedUsers: [], allowedUsers: [] });
function formatPrivacy(settings) {
  if (!settings) return defaultPrivacy();
  return {
    privacy: settings.privacy,
    excludedUsers: (settings.excludedUsers || []).map(String),
    allowedUsers: (settings.allowedUsers || []).map(String),
  };
}
async function readPrivacy(userId) {
  return formatPrivacy(await StatusPrivacy.findById(userId).lean());
}
async function resolvePostPrivacy(body, userId) {
  // Explicit per-post selection overrides the saved default.
  if (Object.prototype.hasOwnProperty.call(body, 'privacy')) {
    return validatePrivacy(body, userId);
  }
  // Avoid silently ignoring a list passed without a privacy mode.
  if (parseUserList(body.excludedUsers).length || parseUserList(body.allowedUsers).length) {
    fail(400, 'Specify privacy when selecting contacts');
  }
  // Preserve saved exclusions even if a contact temporarily becomes unavailable.
  // Current eligibility and blocks are checked again at read/view/reply time.
  return readPrivacy(userId);
}
const activeFilter = () => ({ isDeleted: false, expiresAt: { $gt: new Date() } });
const audienceFilter = userId => ({ $or: [
  { privacy: 'contacts' },
  { privacy: 'except', excludedUsers: { $ne: userId } },
  { privacy: 'only', allowedUsers: userId },
] });

// Do not expose private Cloudinary identifiers or other people's viewer lists.
function formatStatus(status, currentUserId, isOwner = false) {
  const data = status.toObject ? status.toObject() : { ...status };
  data.hasViewed = (data.viewers || []).some(v => String(v.user) === String(currentUserId));
  if (isOwner) data.viewCount = (data.viewers || []).length;
  else { delete data.privacy; delete data.excludedUsers; delete data.allowedUsers; }
  delete data.viewers;
  if (data.attachment) {
    const { fileName, fileSize, mimeType } = data.attachment;
    data.attachment = { fileName, fileSize, mimeType };
    data.mediaUrl = `/api/status/media/${data._id}`;
  }
  return data;
}

// 1. TEXT STATUS
const createTextStatus = wrap(async (req, res) => {
  const userId = req.user._id;
  const body = req.body || {};
  const { text, backgroundColor = '#075e54', textColor = '#ffffff', fontStyle = 'normal' } = body;
  if (typeof text !== 'string' || !text.trim() || text.trim().length > 1000) fail(400, 'Enter valid status text');
  if (typeof backgroundColor !== 'string' || typeof textColor !== 'string' || !COLOR_PATTERN.test(backgroundColor) || !COLOR_PATTERN.test(textColor)) fail(400, 'Invalid status color');
  if (!FONT_STYLES.includes(fontStyle)) fail(400, 'Invalid font style');
  const privacy = await resolvePostPrivacy(body, userId);
  const status = await Status.create({ user: userId, statusType: 'text', text: text.trim(), backgroundColor, textColor, fontStyle, ...privacy, expiresAt: new Date(Date.now() + STATUS_DURATION), isDeleted: false });
  return res.status(201).json({ success: true, message: 'Status created successfully', data: formatStatus(status, userId, true) });
});

// 2. MY STATUSES
const getMyStatuses = wrap(async (req, res) => {
  const statuses = await Status.find({ user: req.user._id, ...activeFilter() }).sort({ createdAt: -1 }).lean();
  return res.json({ success: true, count: statuses.length, data: statuses.map(s => formatStatus(s, req.user._id, true)) });
});

// 3. CONTACT STATUS FEED
const getStatusFeed = wrap(async (req, res) => {
  const userId = req.user._id;
  const contacts = await getStatusContactIds(userId);
  if (!contacts.length) return res.json({ success: true, count: 0, data: [] });
  const statuses = await Status.find({ user: { $in: contacts }, ...activeFilter(), ...audienceFilter(userId) }).populate('user', '_id name').sort({ createdAt: -1 }).lean();
  return res.json({ success: true, count: statuses.length, data: statuses.map(s => formatStatus(s, userId)) });
});

// 4. UPLOAD PHOTO OR VIDEO STATUS
const createMediaStatus = wrap(async (req, res) => {
  const userId = req.user._id;
  const body = req.body || {};
  const { text = '' } = body;
  if (!req.file?.buffer?.length) fail(400, 'Select a photo or video');
  if (req.file.buffer.length > MAX_FILE_SIZE) fail(413, 'Maximum file size is 10 MB');
  if (typeof text !== 'string' || text.trim().length > 1000) fail(400, 'Invalid status caption');
  // Reject unsupported content before uploading to Cloudinary.
  const { fileTypeFromBuffer } = await import('file-type');
  const detected = await fileTypeFromBuffer(req.file.buffer);
  if (!detected || !['jpg', 'png', 'webp', 'gif', 'mp4', 'webm'].includes(detected.ext)) fail(415, 'Only JPG, PNG, WEBP, GIF, MP4 and WEBM files are allowed');
  const privacy = await resolvePostPrivacy(body, userId);
  const uploader = typeof uploadMedia === 'function' ? uploadMedia : uploadMedia.uploadMedia;
  if (typeof uploader !== 'function') throw new Error('Invalid uploadMedia export');
  let uploaded;
  let saved = false;
  try {
    uploaded = await uploader(req.file);
    const { messageType, attachment, duration } = uploaded || {};
    if (!attachment?.publicId) throw new Error('Invalid uploadMedia result');
    if (!['image', 'video'].includes(messageType)) fail(415, 'Only photos and videos are allowed');
    if (attachment.resourceType !== messageType) throw new Error('Invalid media resource type');
    let videoDuration = 0;
    if (messageType === 'video') {
      videoDuration = Number(duration);
      if (!Number.isFinite(videoDuration) || videoDuration <= 0 || videoDuration > 30) fail(400, 'Video must be 30 seconds or shorter');
    }
    const status = await Status.create({ user: userId, statusType: messageType, text: text.trim(), attachment, duration: videoDuration, ...privacy, expiresAt: new Date(Date.now() + STATUS_DURATION), isDeleted: false });
    saved = true;
    return res.status(201).json({ success: true, message: 'Status created successfully', data: formatStatus(status, userId, true) });
  } finally {
    if (!saved && uploaded?.attachment?.publicId) {
      try { await cloudinary.uploader.destroy(uploaded.attachment.publicId, { resource_type: uploaded.attachment.resourceType, type: 'authenticated', invalidate: true }); }
      catch (error) { console.error('Status media cleanup error:', error.message); }
    }
  }
});

// Shared access check for future viewer/reply features as well as media.
async function getAccessibleStatus(statusId, userId) {
  if (!validId(statusId)) fail(400, 'Invalid status ID');
  const status = await Status.findOne({ _id: statusId, ...activeFilter() }).lean();
  if (!status) fail(404, 'Status not found or access denied');
  if (String(status.user) === String(userId)) return status;
  if (!await isEligibleStatusContact(userId, status.user)) fail(404, 'Status not found or access denied');
  const allowed = status.privacy === 'contacts' ||
    (status.privacy === 'except' && !(status.excludedUsers || []).some(id => String(id) === String(userId))) ||
    (status.privacy === 'only' && (status.allowedUsers || []).some(id => String(id) === String(userId)));
  if (!allowed) fail(404, 'Status not found or access denied');
  return status;
}

// 5. PROTECTED PHOTO / VIDEO DELIVERY
const getStatusMedia = wrap(async (req, res) => {
  const { statusId } = req.params;
  const status = await getAccessibleStatus(statusId, req.user._id);
  const attachment = status.attachment;
  if (!['image', 'video'].includes(status.statusType) || !attachment?.publicId || attachment.resourceType !== status.statusType) fail(404, 'Media not found');
  const response = await fetchCloudinaryMedia(attachment, status.statusType === 'image' && req.query.preview === '1' ? 1080 : 0);
  if (!response.ok) throw new Error(`Cloudinary media fetch failed (${response.status})`);
  const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const allowedMimes = status.statusType === 'image' ? ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] : ['video/mp4', 'video/webm'];
  if (!allowedMimes.includes(mime)) { await response.body?.cancel(); fail(415, 'Unsupported media content'); }
  // Bound memory even if an upstream response is unexpectedly large.
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_FILE_SIZE) fail(413, 'Media exceeds size limit');
    chunks.push(Buffer.from(chunk));
  }
  // Recheck current audience, expiry and asset before returning bytes.
  const latest = await getAccessibleStatus(statusId, req.user._id);
  if (latest.attachment?.publicId !== attachment.publicId) fail(404, 'Media not found');
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  return res.send(Buffer.concat(chunks, size));
});

// 6. MARK STATUS AS VIEWED (one view per account)
const markStatusViewed = wrap(async (req, res) => {
  const userId = req.user._id;
  const { statusId } = req.params;
  const status = await getAccessibleStatus(statusId, userId);

  // The owner's own views never increase the count.
  if (String(status.user) === String(userId)) {
    return res.json({ success: true, hasViewed: true, isOwner: true, newlyViewed: false });
  }

  // Atomic conditional push prevents duplicate views from multiple tabs.
  const result = await Status.updateOne({
    _id: statusId,
    user: status.user,
    ...activeFilter(),
    ...audienceFilter(userId),
    'viewers.user': { $ne: userId },
  }, {
    $push: { viewers: { user: userId, viewedAt: new Date() } },
  }, { runValidators: true });

  // Recheck access before acknowledging a view, including existing views.
  await getAccessibleStatus(statusId, userId);
  return res.json({ success: true, hasViewed: true, newlyViewed: result.modifiedCount === 1 });
});

// 7. GET VIEWERS (status owner only)
const getStatusViewers = wrap(async (req, res) => {
  const { statusId } = req.params;
  const userId = req.user._id;
  if (!validId(statusId)) fail(400, 'Invalid status ID');
  const page = Number(req.query.page || 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) fail(400, 'Invalid page number');
  const limit = 50;
  const status = await Status.findOne({
    _id: statusId,
    user: userId,
    ...activeFilter(),
  }).select('_id viewers').lean();
  if (!status) fail(404, 'Status not found or access denied');

  const viewers = (status.viewers || []).slice().sort((a, b) => new Date(b.viewedAt) - new Date(a.viewedAt));
  const total = viewers.length;
  const selected = viewers.slice((page - 1) * limit, page * limit);
  const users = await User.find({ _id: { $in: selected.map(v => v.user) } }).select('_id name').lean();
  const byId = new Map(users.map(user => [String(user._id), user]));
  const data = selected.map(viewer => ({
    user: byId.get(String(viewer.user)) || { _id: viewer.user, name: 'Unavailable user' },
    viewedAt: viewer.viewedAt,
  }));
  return res.json({ success: true, count: data.length, viewCount: total, page, totalPages: Math.ceil(total / limit), hasMore: page * limit < total, data });
});

// 8. REPLY TO AN ACTIVE STATUS IN PERSONAL CHAT
const replyToStatus = wrap(async (req, res) => {
  const userId = req.user._id;
  const { statusId } = req.params;
  const { text } = req.body || {};
  if (typeof text !== 'string' || !text.trim() || text.trim().length > 1000) {
    fail(400, 'Enter a reply of 1 to 1000 characters');
  }

  // Resolve the recipient on the server; never trust a client receiver ID.
  // The existing helper enforces expiry, audience and both-way blocking.
  const status = await getAccessibleStatus(statusId, userId);
  if (String(status.user) === String(userId)) {
    fail(400, 'You cannot reply to your own status');
  }
  const labels = { text: 'Text', image: 'Photo', video: 'Video' };
  const label = labels[status.statusType];
  if (!label) fail(400, 'Unsupported status type');

  // Recheck expiry after the contact lookup. Do not copy status content,
  // private URLs or media: the reply is an ordinary persistent chat message.
  if (new Date(status.expiresAt).getTime() <= Date.now()) {
    fail(404, 'Status not found or access denied');
  }
  const message = await Message.create({
    sender: userId,
    receiver: status.user,
    text: `↪ Replied to a ${label.toLowerCase()} status\n${text.trim()}`,
    messageType: 'text',
    status: 'sent',
    replyTo: null,
  });
  const data = message.toObject();
  delete data.starredBy;
  delete data.deletedFor;

  // Use the existing authenticated per-user rooms, not a public broadcast.
  // A notification failure must not turn a saved reply into a failed request.
  try {
    const io = req.app.get('io');
    if (io) {
      io.to(String(status.user)).emit('new_message', data);
      io.to(String(userId)).emit('new_message', data);
    }
  } catch (error) {
    console.error('Status reply notification error:', error.message);
  }
  return res.status(201).json({ success: true, message: 'Status reply sent successfully', data });
});

// 9. CONTACTS ELIGIBLE FOR STATUS PRIVACY SELECTION
const getStatusContacts = wrap(async (req, res) => {
  const ids = await getStatusContactIds(req.user._id);
  const contacts = await User.find({
    _id: { $in: ids },
    isBlocked: { $ne: true },
    isPhoneVerified: true,
    'blockedUsers.user': { $ne: req.user._id },
  }).select('_id name').sort({ name: 1, _id: 1 }).lean();
  return res.json({ success: true, count: contacts.length, data: contacts });
});

// 10. GET MY DEFAULT STATUS PRIVACY
const getStatusPrivacy = wrap(async (req, res) => {
  return res.json({ success: true, data: await readPrivacy(req.user._id) });
});

// 11. SAVE MY DEFAULT STATUS PRIVACY
const updateStatusPrivacy = wrap(async (req, res) => {
  const userId = req.user._id;
  const body = req.body || {};
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      !PRIVACY_TYPES.includes(body.privacy) ||
      Object.keys(body).some(key => !['privacy', 'excludedUsers', 'allowedUsers'].includes(key))) {
    fail(400, 'Invalid privacy settings');
  }
  const privacy = await validatePrivacy(body, userId);
  // _id is the authenticated User ID, ensuring one preference per account.
  let saved;
  try {
    saved = await StatusPrivacy.findOneAndUpdate(
      { _id: userId }, { $set: privacy },
      { upsert: true, returnDocument: 'after', runValidators: true }
    ).lean();
  } catch (error) {
    // Handle a concurrent first save safely.
    if (error.code !== 11000) throw error;
    saved = await StatusPrivacy.findOneAndUpdate(
      { _id: userId }, { $set: privacy },
      { returnDocument: 'after', runValidators: true }
    ).lean();
    if (!saved) throw error;
  }
  return res.json({ success: true, message: 'Status privacy saved successfully', data: formatPrivacy(saved) });
});

// 12. DELETE MY STATUS (hide immediately; worker removes stored assets)
const deleteStatus = wrap(async (req, res) => {
  const { statusId } = req.params;
  const userId = req.user._id;
  if (!validId(statusId)) fail(400, 'Invalid status ID');

  const status = await Status.findOneAndUpdate(
    { _id: statusId, user: userId, ...activeFilter() },
    { $set: { isDeleted: true } },
    { returnDocument: 'after', runValidators: true }
  ).select('_id').lean();
  if (!status) fail(404, 'Status not found or access denied');

  try {
    const io = req.app.get('io');
    if (io) io.to(String(userId)).emit('status_deleted', { statusId });
  } catch (error) {
    console.error('Status deletion notification error:', error.message);
  }
  return res.json({ success: true, message: 'Status deleted successfully', data: { statusId } });
});

// 13. INTERNAL CLEANUP JOB (not an HTTP endpoint)
// Never use a MongoDB TTL index here: the attachment ID must survive
// until Cloudinary confirms deletion. The activeFilter blocks expired
// statuses immediately, independently of this worker.
const cleanupFilter = now => ({ $or: [
  { isDeleted: true },
  { expiresAt: { $lte: now } },
] });
let cleanupRunning = false;
let cleanupTimer = null;

async function cleanupExpiredStatuses() {
  if (cleanupRunning || mongoose.connection.readyState !== 1) return;
  cleanupRunning = true;
  try {
    const now = new Date();
    // Oldest updated records first; failed records rotate to the back.
    const statuses = await Status.find(cleanupFilter(now))
      .select('_id attachment statusType')
      .sort({ updatedAt: 1, _id: 1 })
      .limit(25).lean();

    for (const status of statuses) {
      try {
        const attachment = status.attachment;
        if (attachment?.publicId) {
          if (!['image', 'video'].includes(attachment.resourceType)) {
            throw new Error('Unexpected status attachment resource type');
          }
          const result = await cloudinary.uploader.destroy(attachment.publicId, {
            resource_type: attachment.resourceType,
            type: 'authenticated',
            invalidate: true,
            timeout: 15000,
          });
          // Not found is safe: e.g. a prior cleanup deleted the asset
          // but failed to remove its database document.
          if (!['ok', 'not found'].includes(result?.result)) {
            throw new Error('Cloudinary did not confirm deletion');
          }
        }
        // Protect against unexpected asset changes between read and delete.
        const filter = { _id: status._id, ...cleanupFilter(new Date()),
          'attachment.publicId': attachment?.publicId || null };
        await Status.deleteOne(filter);
      } catch (error) {
        console.error('Status cleanup retry needed:', String(status._id), error.message);
        try {
          // Keep metadata for retries, and avoid one failed file starving the queue.
          await Status.updateOne({ _id: status._id, ...cleanupFilter(new Date()) },
            { $set: { updatedAt: new Date() } }, { timestamps: false });
        } catch (retryError) {
          console.error('Status cleanup retry scheduling error:', retryError.message);
        }
      }
    }
  } catch (error) {
    console.error('Status cleanup job error:', error.message);
  } finally {
    cleanupRunning = false;
  }
}

// Call once after MongoDB connects. No extra npm package required.
function startStatusCleanup() {
  if (cleanupTimer) return;
  void cleanupExpiredStatuses();
  cleanupTimer = setInterval(() => { void cleanupExpiredStatuses(); }, 60_000);
  cleanupTimer.unref?.();
  console.log('Status cleanup worker started');
}

module.exports = {
  createTextStatus, getMyStatuses, getStatusFeed, createMediaStatus,
  getStatusMedia, markStatusViewed, getStatusViewers, replyToStatus,
  getStatusContacts, getStatusPrivacy, updateStatusPrivacy,
  deleteStatus, startStatusCleanup,
};
