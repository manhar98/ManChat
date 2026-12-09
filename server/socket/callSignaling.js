const { queueMissedCallNotification, queueGroupMissed } = require('../services/missedCallNotification');
const { queueVideoCallNotification } = require('../services/videoCallNotification');
const { queueVoiceCallNotification } = require('../services/voiceCallNotification');
const mongoose = require('mongoose');
const Call = require('../models/Call');
const User = require('../models/User');
const { isEitherBlocked } = require('../middleware/checkBlocked');
const { buildVoiceIceConfig } = require('../utils/voiceIceConfig');

// Single Node.js / Socket.IO instance only. No audio or SDP is persisted.
const RING_TIMEOUT = 30000;
const PRIVACY_INTERVAL = 15000;
const activeCalls = new Map();
const busyUsers = new Map();
// Shared process-local reservations: group calls cannot overlap personal calls.
const groupReservations = new Map();
const reserveGroupUsers = (ids, owner) => {
  if (ids.some(id => busyUsers.has(id) || groupReservations.has(id))) return false;
  for (const id of ids) groupReservations.set(id, owner);
  return true;
};
const releaseGroupUser = (id, owner) => {
  if (groupReservations.get(id) === owner) groupReservations.delete(id);
};
const lastAttempts = new Map();
// Video support is opt-in per authenticated socket; old voice-only clients are never invited.
const videoReadySockets = new Set();
const upgradeReadySockets = new Set();
const videoRecipients = (io, userId) => [...(io.sockets.adapter.rooms.get(userId) || [])]
  .filter(id => videoReadySockets.has(id) && io.sockets.sockets.get(id)?.connected);
const mayAnswer = (c, socket) => c.callType === 'voice' || c.invitedSockets?.has(socket.id);
const validId = id => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id) && mongoose.isObjectIdOrHexString(id);
const fail = message => { const e = new Error(message); e.isCallError = true; throw e; };
const callData = c => ({ callId: c.id, callerId: c.callerId, callerName: c.callerName,
  receiverId: c.receiverId, receiverName: c.receiverName, callType: c.callType, status: c.status,
  startedAt: c.startedAt, acceptedAt: c.acceptedAt, upgradeSupported: !!c.upgradeSupported });
// History refresh is separate from call_ended, which intentionally precedes the DB write.
const historyChanged = (io, c) => io.to(c.callerId).to(c.receiverId).emit('call_history_updated', { callId: c.id });
const active = c => ['ringing', 'accepted'].includes(c.status);
const enqueue = (c, fn) => { const result = c.queue.then(fn); c.queue = result.catch(() => {}); return result; };
const report = e => console.error('Call service:', e.message);
const release = c => {
  clearTimeout(c.timer); clearInterval(c.privacyTimer); clearTimeout(c.upgrade?.timer);
  if (c.id && activeCalls.get(c.id) === c) activeCalls.delete(c.id);
  for (const id of [c.callerId, c.receiverId]) if (busyUsers.get(id) === c) busyUsers.delete(id);
};
const finish = async (io, c, status, reason, endedBy = null) => {
  if (!c.id || !active(c)) return;
  const old = c.status, endedAt = new Date();
  const duration = c.acceptedAt ? Math.max(0, Math.floor((endedAt - c.acceptedAt) / 1000)) : 0;
  c.status = status;
  clearTimeout(c.timer); clearInterval(c.privacyTimer); clearTimeout(c.upgrade?.timer);
  // Notify honest clients immediately; don't keep their audio open during a slow DB write.
  io.to(c.callerId).to(c.receiverId).emit('call_ended', { ...callData(c), duration, endedAt, endReason: reason, endedBy });
  try {
    const result = await Call.updateOne({ _id: c.id, status: old }, { $set: { status, endedAt, duration, endReason: reason, endedBy } });
    if (result.matchedCount !== 1) console.warn('Call record no longer active:', c.id);
    if (result.matchedCount === 1 && old === 'ringing' && status === 'missed') queueMissedCallNotification({callId:c.id,sender:c.callerId,recipient:c.receiverId,isMissed:()=>c.status==='missed'});
    historyChanged(io, c);
  } catch (e) {
    report(e); // Close local call even when DB is unavailable; startup recovery handles stale rows.
  } finally {
    release(c);
  }
};
const checkPrivacy = async c => {
  const [users, blocked] = await Promise.all([
    User.find({ _id: { $in: [c.callerId, c.receiverId] } }).select('_id name isBlocked isPhoneVerified').lean(),
    isEitherBlocked(c.callerId, c.receiverId)
  ]);
  const caller = users.find(u => String(u._id) === c.callerId);
  const receiver = users.find(u => String(u._id) === c.receiverId);
  return { allowed: !!caller && !!receiver && !caller.isBlocked && !receiver.isBlocked && !!receiver.isPhoneVerified && !blocked, caller, receiver };
};
const recheck = async (io, c) => {
  if (!active(c) || !c.id) return;
  try {
    if (!(await checkPrivacy(c)).allowed) await finish(io, c, 'failed', 'blocked');
  } catch (e) { report(e); await finish(io, c, 'failed', 'network_error'); }
};
const schedulePrivacyCheck = (io, c, force = false) => {
  if ((!force && c.privacyPending) || !active(c)) return c.privacyPending || Promise.resolve();
  const task = enqueue(c, () => recheck(io, c));
  c.privacyPending = task;
  task.then(() => { if (c.privacyPending === task) c.privacyPending = null; }, () => { if (c.privacyPending === task) c.privacyPending = null; });
  return task;
};
// Existing block/unblock controller calls app.get('refreshContactPrivacy').
const onContactPrivacyChanged = async (io, first, second) => {
  const c = busyUsers.get(String(first));
  if (!c || ![c.callerId, c.receiverId].includes(String(second))) return;
  // Serialize behind an in-progress call creation or acceptance.
  await schedulePrivacyCheck(io, c, true);
};
const recoverStaleCalls = async () => {
  const result = await Call.updateMany({ status: { $in: ['ringing', 'accepted'] } }, {
    $set: { status: 'failed', endedAt: new Date(), endReason: 'disconnected', endedBy: null }
  });
  if (result.modifiedCount) console.log('Recovered stale calls:', result.modifiedCount);
};
// Per-account cooldown across tabs. Bound map even with many accounts.
const throttleStart = id => {
  const now = Date.now();
  if (now - (lastAttempts.get(id) || 0) < 2000) fail('Please wait before calling again');
  lastAttempts.delete(id); lastAttempts.set(id, now);
  for (const [key, ts] of lastAttempts) { if (now - ts < 2000 && lastAttempts.size <= 10000) break; lastAttempts.delete(key); }
};
const registerCallEvents = (io, socket) => {
  const userId = String(socket.userId);
  if (!validId(userId)) return;
  const budgets = { command: { count: 0, since: 0 }, signal: { count: 0, since: 0 } };
  const handle = (event, fn) => socket.on(event, async (data, ack) => {
    if (typeof data === 'function') { ack = data; data = {}; }
    try {
      if (!socket.connected) fail('Call disconnected');
      const b = budgets[event === 'call_signal' ? 'signal' : 'command'];
      const now = Date.now();
      if (now - b.since >= 10000) { b.since = now; b.count = 0; }
      if (++b.count > (event === 'call_signal' ? 200 : 30)) fail('Too many call requests');
      if (!data || typeof data !== 'object' || Array.isArray(data)) fail('Invalid call request');
      const result = await fn(data);
      if (typeof ack === 'function') ack({ success: true, ...result });
    } catch (e) {
      if (!e.isCallError) report(e);
      const response = { success: false, message: e.isCallError ? e.message : 'Call operation failed' };
      if (typeof ack === 'function') ack(response);
      else socket.emit('call_error', response);
    }
  });
  const getCall = id => {
    if (!validId(id)) fail('Invalid call ID');
    const c = activeCalls.get(id.toLowerCase());
    if (!c || ![c.callerId, c.receiverId].includes(userId)) fail('Call not found or access denied');
    return c;
  };
  // A future video-capable frontend must register again on every connection.
  handle('call_capabilities', async ({ video, upgrade }) => {
    if (video !== true) fail('Invalid call capabilities');
    videoReadySockets.add(socket.id);
    if (upgrade === true) upgradeReadySockets.add(socket.id);
    return { video: true, upgrade: upgradeReadySockets.has(socket.id) };
  });
  handle('call_start', async ({ receiverId, callType = 'voice' }) => {
    if (!['voice', 'video'].includes(callType)) fail('Invalid call type');
    if (callType === 'video' && !videoReadySockets.has(socket.id)) fail('Video calling is not enabled on this device');
    throttleStart(userId);
    if (!validId(receiverId)) fail('Invalid receiver ID');
    receiverId = receiverId.toLowerCase();
    if (receiverId === userId) fail('You cannot call yourself');
    if (busyUsers.has(userId) || busyUsers.has(receiverId) || groupReservations.has(userId) || groupReservations.has(receiverId)) fail('User is busy');
    const c = { id: null, callerId: userId, receiverId, callerSocketId: socket.id, receiverSocketId: null,
      callType, invitedSockets: new Set(), status: 'ringing', startedAt: new Date(), acceptedAt: null, queue: Promise.resolve(), offerSent: false, answerSent: false };
    busyUsers.set(userId, c); busyUsers.set(receiverId, c);
    return enqueue(c, async () => {
      try {
        const privacy = await checkPrivacy(c);
        if (!privacy.allowed) fail('Call unavailable');
        if (!socket.connected) fail('Call disconnected');
        c.callerName = privacy.caller.name; c.receiverName = privacy.receiver.name;
        // An online receiver using an older client should not get a misleading voice-call alert.
        if (callType === 'video' && io.sockets.adapter.rooms.get(receiverId)?.size && !videoRecipients(io, receiverId).length) {
          fail('Recipient needs a video-capable client');
        }
        const row = await Call.create({ caller: userId, receiver: receiverId, callType, status: 'ringing', startedAt: c.startedAt });
        c.id = String(row._id); activeCalls.set(c.id, c);
        historyChanged(io, c);
        // Re-check after the DB write, before notifying the receiver.
        if (!(await checkPrivacy(c)).allowed) { await finish(io, c, 'failed', 'blocked'); return callData(c); }
        if (!socket.connected) { await finish(io, c, 'cancelled', 'disconnected'); return callData(c); }
        if (!io.sockets.adapter.rooms.get(receiverId)?.size) { await finish(io, c, 'missed', 'no_answer'); return callData(c); }
        if (callType === 'video') {
          const recipients = videoRecipients(io, receiverId);
          if (!recipients.length) { await finish(io, c, 'failed', 'network_error'); return callData(c); }
          c.invitedSockets = new Set(recipients);
          for (const id of recipients) io.to(id).emit('call_incoming', callData(c));
          queueVideoCallNotification({callId:c.id,sender:userId,recipient:receiverId,isRinging:()=>c.status==='ringing'&&c.callType==='video'});
        } else {
          io.to(receiverId).emit('call_incoming', callData(c));
          queueVoiceCallNotification({callId:c.id,sender:userId,recipient:receiverId,isRinging:()=>c.status==='ringing'});
        }
        socket.emit('call_ringing', callData(c));
        c.timer = setTimeout(() => enqueue(c, async () => { if (c.status === 'ringing') await finish(io, c, 'missed', 'no_answer'); }).catch(report), RING_TIMEOUT);
        c.timer.unref?.();
        c.privacyTimer = setInterval(() => schedulePrivacyCheck(io, c).catch(report), PRIVACY_INTERVAL);
        c.privacyTimer.unref?.();
        return callData(c);
      } catch (e) {
        if (c.id && active(c)) await finish(io, c, 'failed', 'network_error'); else release(c);
        throw e;
      }
    });
  });
  handle('call_accept', async ({ callId }) => {
    const c = getCall(callId);
    return enqueue(c, async () => {
      if (c.receiverId !== userId || c.status !== 'ringing' || !mayAnswer(c, socket)) fail('Call cannot be accepted');
      try { if (!(await checkPrivacy(c)).allowed) { await finish(io, c, 'failed', 'blocked'); fail('Call unavailable'); } }
      catch (e) { if (!e.isCallError) await finish(io, c, 'failed', 'network_error'); throw e; }
      if (!socket.connected || !io.sockets.sockets.has(c.callerSocketId)) { await finish(io, c, 'failed', 'disconnected'); fail('User disconnected'); }
      const acceptedAt = new Date();
      const result = await Call.updateOne({ _id: c.id, status: 'ringing' }, { $set: { status: 'accepted', acceptedAt } });
      if (result.modifiedCount !== 1) { await finish(io, c, 'failed', 'network_error'); fail('Call is no longer available'); }
      clearTimeout(c.timer); c.status = 'accepted'; c.acceptedAt = acceptedAt; c.receiverSocketId = socket.id;
      c.upgradeSupported = c.callType === 'voice' && upgradeReadySockets.has(c.callerSocketId) && upgradeReadySockets.has(c.receiverSocketId);
      historyChanged(io, c);
      if (!socket.connected || !io.sockets.sockets.has(c.callerSocketId)) { await finish(io, c, 'failed', 'disconnected'); fail('User disconnected'); }
      io.to(c.callerSocketId).to(c.receiverSocketId).emit('call_accepted', callData(c));
      io.to(c.receiverId).except(socket.id).emit('call_answered_elsewhere', { callId: c.id });
      return callData(c);
    });
  });
  handle('call_reject', async ({ callId }) => {
    const c = getCall(callId);
    return enqueue(c, async () => {
      if (c.receiverId !== userId || c.status !== 'ringing' || !mayAnswer(c, socket)) fail('Call cannot be rejected');
      await finish(io, c, 'rejected', 'rejected', userId);
    });
  });
  handle('call_end', async ({ callId }) => {
    const c = getCall(callId);
    return enqueue(c, async () => {
      if (c.status === 'ringing' && socket.id === c.callerSocketId) return finish(io, c, 'cancelled', 'cancelled', userId);
      if (c.status === 'accepted' && [c.callerSocketId, c.receiverSocketId].includes(socket.id)) return finish(io, c, 'completed', 'normal', userId);
      fail('Call cannot be ended');
    });
  });
  // The initial voice SDP reserves an empty video transceiver on new clients.
  // Consent and readiness are serialized on the existing call; no new call ID.
  const upgradePeer = c => {
    if (c.status !== 'accepted' || c.callType !== 'voice' || !c.upgradeSupported || !c.answerSent ||
        ![c.callerSocketId, c.receiverSocketId].includes(socket.id) || !socket.connected) fail('Video upgrade unavailable');
    const other = socket.id === c.callerSocketId ? c.receiverSocketId : c.callerSocketId;
    if (!io.sockets.sockets.get(other)?.connected) fail('Other user disconnected');
    return other;
  };
  const emitUpgrade = (c, event, extra = {}) => io.to(c.callerSocketId).to(c.receiverSocketId).emit(event, {callId:c.id, upgradeId:c.upgrade.id, ...extra});
  const cancelUpgrade = (c, reason) => {
    if (!c.upgrade) return;
    clearTimeout(c.upgrade.timer);
    emitUpgrade(c, 'call_upgrade_cancelled', {reason});
    c.upgrade = null;
  };
  const armUpgrade = (c, ms) => {
    const u = c.upgrade;
    clearTimeout(u.timer);
    u.timer = setTimeout(() => enqueue(c, () => { if (c.upgrade === u) cancelUpgrade(c, 'Video request timed out'); }).catch(report), ms);
    u.timer.unref?.();
  };
  handle('call_upgrade_request', async ({callId}) => {
    const c = getCall(callId);
    return enqueue(c, async () => {
      upgradePeer(c);
      if (c.upgrade) fail('Video request already pending');
      if (Date.now() - (c.lastUpgrade || 0) < 3000) fail('Please wait before requesting again');
      if (!(await checkPrivacy(c)).allowed) { await finish(io,c,'failed','blocked'); fail('Call unavailable'); }
      upgradePeer(c);
      c.lastUpgrade = Date.now();
      c.upgrade = {id:String(c.upgradeSeq = (c.upgradeSeq || 0)+1), requester:socket.id, phase:'requested', ready:new Set()};
      armUpgrade(c,30000);
      emitUpgrade(c,'call_upgrade_requested',{requesterId:userId});
      return {upgradeId:c.upgrade.id};
    });
  });
  handle('call_upgrade_response', async ({callId,upgradeId,accept}) => {
    const c = getCall(callId);
    return enqueue(c, async () => {
      upgradePeer(c);
      const u=c.upgrade;
      if (!u || u.id!==upgradeId || u.phase!=='requested' || u.requester===socket.id || typeof accept!=='boolean') fail('Video request unavailable');
      if (!accept) { cancelUpgrade(c,'Video request declined'); return; }
      if (!(await checkPrivacy(c)).allowed) { await finish(io,c,'failed','blocked'); fail('Call unavailable'); }
      upgradePeer(c);
      u.phase='preparing'; armUpgrade(c,45000); emitUpgrade(c,'call_upgrade_prepare');
    });
  });
  handle('call_upgrade_cancel', async ({callId,upgradeId}) => {
    const c=getCall(callId);
    return enqueue(c, () => { upgradePeer(c); if (!c.upgrade || c.upgrade.id!==upgradeId) fail('Video request unavailable'); cancelUpgrade(c,'Video upgrade cancelled; voice continues'); });
  });
  handle('call_upgrade_ready', async ({callId,upgradeId}) => {
    const c=getCall(callId);
    return enqueue(c, async () => {
      upgradePeer(c);
      const u=c.upgrade;
      if (!u || u.id!==upgradeId || u.phase!=='preparing') fail('Video request unavailable');
      u.ready.add(socket.id);
      if (u.ready.size!==2) return;
      if (!(await checkPrivacy(c)).allowed) { await finish(io,c,'failed','blocked'); fail('Call unavailable'); }
      upgradePeer(c);
      let result;
      try { result=await Call.updateOne({_id:c.id,status:'accepted',callType:'voice'},{$set:{callType:'video'}}); }
      catch (e) { report(e); cancelUpgrade(c,'Could not save video upgrade'); return; }
      if (result.matchedCount!==1) { cancelUpgrade(c,'Could not save video upgrade'); return; }
      clearTimeout(u.timer); c.callType='video';
      emitUpgrade(c,'call_upgrade_committed'); c.upgrade=null; historyChanged(io,c);
    });
  });
  // Only the two selected sockets in an accepted call may request relay credentials.
  handle('call_ice_config', async ({ callId }) => {
    const c = getCall(callId);
    if (c.status !== 'accepted' || ![c.callerSocketId, c.receiverSocketId].includes(socket.id)) fail('Call configuration access denied');
    while (c.privacyPending) await c.privacyPending;
    if (c.status !== 'accepted' || !socket.connected) fail('Call is not accepted');
    try { return buildVoiceIceConfig(userId); }
    catch (e) { report(e); fail('Call relay configuration is unavailable'); }
  });
  handle('call_signal', async ({ callId, signal }) => {
    const c = getCall(callId);
    const caller = socket.id === c.callerSocketId, receiver = socket.id === c.receiverSocketId;
    if (!caller && !receiver) fail('Call signaling access denied');
    // If a privacy check is already in flight, wait for the result before relay.
    while (c.privacyPending) await c.privacyPending;
    if (c.status !== 'accepted' || !socket.connected) fail('Call is not accepted');
    if (!signal || typeof signal !== 'object' || Array.isArray(signal)) fail('Invalid WebRTC signal');
    let safe;
    if (signal.type === 'offer' || signal.type === 'answer') {
      const offer = signal.type === 'offer';
      if ((offer ? !caller || c.offerSent : !receiver || !c.offerSent || c.answerSent) || typeof signal.sdp !== 'string' || !signal.sdp.length || signal.sdp.length > 100000) fail('Invalid SDP signal');
      safe = { type: signal.type, sdp: signal.sdp };
      if (offer) c.offerSent = true; else c.answerSent = true;
    } else if (signal.type === 'ice') {
      const x = signal.candidate;
      if (!x || typeof x.candidate !== 'string' || x.candidate.length > 4096 ||
        (x.sdpMid != null && (typeof x.sdpMid !== 'string' || x.sdpMid.length > 256)) ||
        (x.sdpMLineIndex != null && (!Number.isSafeInteger(x.sdpMLineIndex) || x.sdpMLineIndex < 0 || x.sdpMLineIndex > 65535)) ||
        (x.usernameFragment != null && (typeof x.usernameFragment !== 'string' || x.usernameFragment.length > 256))) fail('Invalid ICE candidate');
      safe = { type: 'ice', candidate: { candidate: x.candidate, sdpMid: x.sdpMid ?? null, sdpMLineIndex: x.sdpMLineIndex ?? null, usernameFragment: x.usernameFragment ?? null } };
    } else fail('Invalid signal type');
    const target = caller ? c.receiverSocketId : c.callerSocketId;
    if (!io.sockets.sockets.has(target)) fail('Other user disconnected');
    io.to(target).emit('call_signal', { callId: c.id, senderId: userId, callType: c.callType, signal: safe });
  });
  // Camera status is informational; actual media is controlled by the sender's track.
  // Only the two selected sockets of an accepted video call may exchange it.
  handle('call_camera_state', async ({ callId, enabled }) => {
    if (typeof enabled !== 'boolean') fail('Invalid camera state');
    const c = getCall(callId);
    const caller = socket.id === c.callerSocketId, receiver = socket.id === c.receiverSocketId;
    if (c.callType !== 'video' || (!caller && !receiver)) fail('Camera state access denied');
    while (c.privacyPending) await c.privacyPending;
    if (c.status !== 'accepted' || !socket.connected) fail('Call is not accepted');
    const target = caller ? c.receiverSocketId : c.callerSocketId;
    if (!io.sockets.sockets.get(target)?.connected) fail('Other user disconnected');
    io.to(target).emit('call_camera_state', { callId: c.id, senderId: userId, callType: 'video', enabled });
  });
  socket.on('disconnect', () => {
    videoReadySockets.delete(socket.id);
    upgradeReadySockets.delete(socket.id);
    const c = busyUsers.get(userId);
    if (!c) return;
    enqueue(c, async () => {
      if (c.status === 'accepted' && [c.callerSocketId, c.receiverSocketId].includes(socket.id)) await finish(io, c, 'failed', 'disconnected', userId);
      else if (c.status === 'ringing') {
        if (socket.id === c.callerSocketId) await finish(io, c, 'cancelled', 'disconnected', userId);
        else if (userId === c.receiverId) {
          c.invitedSockets.delete(socket.id);
          const hasReceiver = c.callType === 'video'
            ? [...c.invitedSockets].some(id => io.sockets.sockets.get(id)?.connected)
            : !!io.sockets.adapter.rooms.get(userId)?.size;
          if (!hasReceiver) await finish(io, c, 'missed', 'disconnected');
        }
      }
    }).catch(report);
  });
};
module.exports = registerCallEvents;
module.exports.onContactPrivacyChanged = onContactPrivacyChanged;
module.exports.recoverStaleCalls = recoverStaleCalls;

module.exports.reserveGroupUsers = reserveGroupUsers;
module.exports.releaseGroupUser = releaseGroupUser;
