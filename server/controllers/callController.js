const mongoose = require("mongoose");
const Call = require("../models/Call");

const FINAL_STATUSES = [
  "rejected",
  "missed",
  "busy",
  "cancelled",
  "completed",
  "failed",
];
const PAGE_SIZE = 30;
const validId = (value) =>
  typeof value === "string" &&
  /^[a-f\d]{24}$/i.test(value) &&
  mongoose.isObjectIdOrHexString(value);
const participantFilter = (userId) => ({
  $or: [{ caller: userId }, { receiver: userId }],
  deletedFor: { $ne: userId },
});
const noStore = (res) => res.setHeader("Cache-Control", "private, no-store");
const sendError = (res, code, message) =>
  res.status(code).json({ success: false, message });
const authId = (req) => String(req.user?._id || "");
const publicFields =
  "_id caller receiver callType status startedAt acceptedAt endedAt duration endedBy endReason createdAt updatedAt";
const formatCall = (call, userId) => {
  const data = { ...call };
  data.callType = data.callType === "video" ? "video" : "voice";
  data.direction =
    String(data.caller?._id || data.caller) === userId
      ? "outgoing"
      : "incoming";
  data.isMissed = data.direction === "incoming" && data.status === "missed";
  delete data.deletedFor;
  return data;
};
const publicQuery = (query) =>
  query
    .select(publicFields)
    .populate("caller", "_id name")
    .populate("receiver", "_id name");

// GET /api/calls/history?type=missed&callType=video&page=1
const getCallHistory = async (req, res) => {
  noStore(res);
  try {
    const userId = authId(req);
    if (!validId(userId)) return sendError(res, 401, "Authentication required");
    const { type = "all", callType = "all", page: rawPage = "1" } = req.query;
    if (typeof rawPage !== "string" || !/^\d{1,4}$/.test(rawPage))
      return sendError(res, 400, "Invalid page number");
    const page = Number(rawPage);
    if (page < 1 || page > 1000)
      return sendError(res, 400, "Invalid page number");
    if (!["all", "incoming", "outgoing", "missed"].includes(type))
      return sendError(res, 400, "Invalid call filter");
    if (!["all", "voice", "video"].includes(callType))
      return sendError(res, 400, "Invalid call type");
    const filter = participantFilter(userId);
    if (type === "incoming" || type === "missed") filter.receiver = userId;
    if (type === "outgoing") filter.caller = userId;
    if (type === "missed") filter.status = "missed";
    if (callType === "video") filter.callType = "video";
    // Older records without a type are treated as voice, not video.
    if (callType === "voice") filter.callType = { $in: ["voice", null] };
    const [calls, total] = await Promise.all([
      publicQuery(Call.find(filter))
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .lean(),
      Call.countDocuments(filter),
    ]);
    return res
      .status(200)
      .json({
        success: true,
        count: calls.length,
        total,
        page,
        totalPages: Math.ceil(total / PAGE_SIZE),
        hasMore: page * PAGE_SIZE < total,
        data: calls.map((call) => formatCall(call, userId)),
      });
  } catch (error) {
    console.error("Call History Error:", error.message);
    return sendError(res, 500, "Failed to load call history");
  }
};

const getCallDetails = async (req, res) => {
  noStore(res);
  try {
    const userId = authId(req),
      { callId } = req.params;
    if (!validId(userId)) return sendError(res, 401, "Authentication required");
    if (!validId(callId)) return sendError(res, 400, "Invalid call ID");
    const call = await publicQuery(
      Call.findOne({ _id: callId, ...participantFilter(userId) }),
    ).lean();
    if (!call) return sendError(res, 404, "Call not found or access denied");
    return res
      .status(200)
      .json({ success: true, data: formatCall(call, userId) });
  } catch (error) {
    console.error("Call Details Error:", error.message);
    return sendError(res, 500, "Failed to load call details");
  }
};

const deleteCallHistory = async (req, res) => {
  noStore(res);
  try {
    const userId = authId(req),
      { callId } = req.params;
    if (!validId(userId)) return sendError(res, 401, "Authentication required");
    if (!validId(callId)) return sendError(res, 400, "Invalid call ID");
    // Atomic per-user soft deletion, restricted to completed/terminal calls.
    const call = await Call.findOneAndUpdate(
      {
        _id: callId,
        ...participantFilter(userId),
        status: { $in: FINAL_STATUSES },
      },
      { $addToSet: { deletedFor: userId } },
      { returnDocument: "after" },
    )
      .select("_id")
      .lean();
    if (!call) return sendError(res, 404, "Call unavailable or still active");
    const io = req.app.get("io");
    if (io)
      io.to(userId).emit("call_history_deleted", { callId: String(call._id) });
    return res
      .status(200)
      .json({ success: true, message: "Call history deleted successfully" });
  } catch (error) {
    console.error("Delete Call History Error:", error.message);
    return sendError(res, 500, "Failed to delete call history");
  }
};
module.exports = { getCallHistory, getCallDetails, deleteCallHistory };
