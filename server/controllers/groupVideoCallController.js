const Group = require('../models/Group');
const User = require('../models/User');
const GroupCall = require('../models/GroupCall');
const GroupVideoCall = require('../models/GroupVideoCall');

const PAGE_SIZE = 30;
const MAX = 4;
const validId = id => typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id);
const normalizeId = id => String(id).toLowerCase();
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const authId = req => {
  const id = String(req.user?._id || '');
  if (!validId(id)) fail(401, 'Authentication required');
  return normalizeId(id);
};
const groupIdOf = req => {
  if (!validId(req.params.groupId)) fail(400, 'Invalid group ID');
  return normalizeId(req.params.groupId);
};
const wrap = fn => async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  try { return await fn(req, res); }
  catch (error) {
    const status = [400,401,403,404,409].includes(error.status) ? error.status : 500;
    if (status === 500) console.error('Group Video Call API Error:', error.message);
    return res.status(status).json({ success: false, message: status === 500 ? 'Group call operation failed' : error.message });
  }
};
const ok = (res, data) => res.status(200).json({ success: true, data });
const memberOf = (group, id) => group.members.find(m => normalizeId(m.user) === id);
async function requireMember(groupId, userId) {
  const group = await Group.findOne({ _id: groupId, isActive: true, 'members.user': userId })
    .select('_id name members.user members.joinedAt').lean();
  const member = group && memberOf(group, userId);
  if (!member) fail(404, 'Group not found or access denied');
  return { group, member };
}
const blocks = (a,b) => (a.blockedUsers || []).some(row => normalizeId(row.user) === normalizeId(b._id));
const compatible = (a,b) => !blocks(a,b) && !blocks(b,a);
async function loadAvailableUsers(ids) {
  return User.find({ _id: { $in: ids }, isBlocked: { $ne: true }, isPhoneVerified: true })
    .select({ _id: 1, name: 1, blockedUsers: 1 }).lean();
}
// Read-only preflight, also reusable by Step 3. Re-run at actual start/join;
// it is not an authorization token, reservation, or concurrency lock.
async function prepareGroupVideoCall(groupId, hostId, inviteeIds) {
  if (!validId(groupId) || !validId(hostId)) fail(400, 'Invalid group or user ID');
  groupId = normalizeId(groupId); hostId = normalizeId(hostId);
  if (!Array.isArray(inviteeIds) || inviteeIds.length < 1 || inviteeIds.length >= MAX || inviteeIds.some(id => !validId(id)))
    fail(400, `Select 1–${MAX-1} other group members`);
  const ids = [hostId, ...inviteeIds.map(normalizeId)];
  if (new Set(ids).size !== ids.length) fail(400, 'Duplicate or self invitation');
  const { group } = await requireMember(groupId, hostId);
  if (ids.some(id => !memberOf(group, id))) fail(403, 'One or more selected members are unavailable');
  const users = await loadAvailableUsers(ids);
  if (users.length !== ids.length) fail(403, 'One or more selected members are unavailable');
  // Check every pair, not just host -> invitee. Never expose who blocked whom.
  for (let i=0; i<users.length; i++) for (let j=i+1; j<users.length; j++) {
    if (!compatible(users[i],users[j])) fail(403, 'One or more selected members are unavailable');
  }
  if (await GroupCall.exists({ group: groupId, status: 'active' }) || await GroupVideoCall.exists({ group: groupId, status: 'active' })) fail(409, 'A group call is already active');
  return { groupId, hostId, participantIds: ids, callType: 'video', maxParticipants: MAX };
}
const getEligibleMembers = wrap(async (req,res) => {
  const userId = authId(req), groupId = groupIdOf(req);
  const { group } = await requireMember(groupId,userId);
  const users = await loadAvailableUsers(group.members.map(m => m.user));
  const self = users.find(u => normalizeId(u._id) === userId);
  if (!self) fail(403,'Account is unavailable');
  const data = users.filter(u => normalizeId(u._id) !== userId && compatible(self,u))
    .map(u => ({ userId: String(u._id), name: u.name }))
    .sort((a,b) => a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId));
  return ok(res, { groupId, maxParticipants: MAX, members: data });
});
const validateCallRequest = wrap(async (req,res) => {
  const userId = authId(req), groupId = groupIdOf(req);
  if (req.body?.callType !== undefined && req.body.callType !== 'video') fail(400,'Only group video calls are available');
  return ok(res, await prepareGroupVideoCall(groupId,userId,req.body?.memberIds));
});
// Current membership, participation and membership tenure are required for access.
const visibleFilter = (groupId,userId,member) => {
  const joinedAt = member.joinedAt && new Date(member.joinedAt);
  if (!joinedAt || !Number.isFinite(joinedAt.getTime())) fail(403,'Group membership date is unavailable');
  return { group: groupId, 'participants.user': userId, startedAt: { $gte:joinedAt } };
};
const fields = '_id group host callType status participants.user participants.status participants.invitedAt participants.joinedAt participants.leftAt startedAt connectedAt endedAt duration endedBy endReason';
const publicQuery = query => query.select(fields);
const getActiveCall = wrap(async (req,res) => {
  const userId = authId(req), groupId = groupIdOf(req);
  const { member } = await requireMember(groupId,userId);
  const call = await publicQuery(GroupVideoCall.findOne({ ...visibleFilter(groupId,userId,member), status:'active' })).lean();
  return ok(res, call || null);
});
const getGroupCallHistory = wrap(async (req,res) => {
  const userId = authId(req), groupId = groupIdOf(req);
  const rawPage = req.query.page ?? '1';
  if (typeof rawPage !== 'string' || !/^\d{1,4}$/.test(rawPage) || Number(rawPage)<1 || Number(rawPage)>1000) fail(400,'Invalid page number');
  const page = Number(rawPage);
  const { member } = await requireMember(groupId,userId);
  const filter = { ...visibleFilter(groupId,userId,member), status: { $in:['ended','cancelled','failed'] } };
  const [data,total] = await Promise.all([
    publicQuery(GroupVideoCall.find(filter)).sort({createdAt:-1,_id:-1}).skip((page-1)*PAGE_SIZE).limit(PAGE_SIZE).lean(),
    GroupVideoCall.countDocuments(filter),
  ]);
  return res.json({success:true,data,count:data.length,total,page,totalPages:Math.ceil(total/PAGE_SIZE),hasMore:page*PAGE_SIZE<total});
});
const getGroupCallDetails = wrap(async (req,res) => {
  const userId = authId(req), groupId = groupIdOf(req);
  if (!validId(req.params.callId)) fail(400,'Invalid call ID');
  const { member } = await requireMember(groupId,userId);
  const call = await publicQuery(GroupVideoCall.findOne({ _id:normalizeId(req.params.callId), ...visibleFilter(groupId,userId,member) })).lean();
  if (!call) fail(404,'Group call not found or access denied');
  return ok(res,call);
});
module.exports = { getEligibleMembers, validateCallRequest, getActiveCall, getGroupCallHistory, getGroupCallDetails, prepareGroupVideoCall };
