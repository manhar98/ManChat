require("dotenv").config({ quiet: true });
const {
  createConfiguredSavedCleanupRuntime,
  verifySavedCleanupIndexes,
} = require("./services/savedCleanupActivation");
const { loadConfig } = require("./config/productionConfig");
const { listen, createShutdown } = require("./services/serverLifecycle");
let runtimeConfig;
let savedCleanupRuntime;
try {
  runtimeConfig = loadConfig();
  savedCleanupRuntime = createConfiguredSavedCleanupRuntime();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
const express = require("express");
const cors = require("cors");
const http = require("http");
const {
  verifyToken,
  allowed,
  validSecret,
} = require("./utils/sessionSecurity");
validSecret();
const mongoose = require("mongoose");
const { Server } = require("socket.io");
const connectDB = require("./config/db");
const User = require("./models/User");
const { isEitherBlocked } = require("./middleware/checkBlocked");
const authRoutes = require("./routes/authRoutes");
const otpRoutes = require("./routes/otpRoutes");
const profileRoutes = require("./routes/profileRoutes");
const userRoutes = require("./routes/userRoutes");
const messageRoutes = require("./routes/messageRoutes");
const savedMessageRoutes = require("./routes/savedMessageRoutes");
const groupRoutes = require("./routes/groupRoutes");
const statusRoutes = require("./routes/statusRoutes");
const callRoutes = require("./routes/callRoutes");
const groupCallRoutes = require("./routes/groupCallRoutes");
const groupVideoCallRoutes = require("./routes/groupVideoCallRoutes");
const registerCallEvents = require("./socket/callSignaling");
const registerGroupCallEvents = require("./socket/groupCallSignaling");
const registerGroupVideoCallEvents = require("./socket/groupVideoCallSignaling");
const { startStatusCleanup } = require("./controllers/statusController");

const {
  startSavedUploadRecovery,
  stopSavedUploadRecovery,
} = require("./services/savedUploadRecoveryWorker");
const app = express();
app.set("trust proxy", runtimeConfig.trustProxy);
let serving = false;
// SECURITY_STEP_7
const monitoring = require("./middleware/securityMonitoring").createMonitoring({
  ready: () => serving && mongoose.connection.readyState === 1,
});
app.use(monitoring.request);
const origin = runtimeConfig.origin;
// SECURITY_STEP_2
const apiSecurity = require("./middleware/apiSecurity");
apiSecurity.install(app, origin);
app.use(
  cors({
    origin,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);
app.use(express.json({ limit: "100kb" }));
app.use(
  express.urlencoded({ extended: true, limit: "100kb", parameterLimit: 200 }),
);
app.use(apiSecurity.parserError);
apiSecurity.installAfterParsing(app);
app.use("/api/push", require("./routes/pushRoutes"));
app.use("/api/keys", require("./routes/keyDirectoryRoutes"));
app.use("/api/admin", apiSecurity.limiter({ limit: 120, windowMs: 60000 }), require("./routes/adminRoutes"));
app.use("/api/reports", require("./routes/reportRoutes"));
app.use("/api/auth", authRoutes);
app.use("/api/matrix-account", require("./routes/matrixAccountRoutes"));
app.use("/api/matrix-peer", require("./routes/matrixPeerRoutes"));
app.use("/api/matrix-group", require("./routes/matrixGroupRoutes"));
app.use("/api/otp", otpRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/users", userRoutes);
app.use("/api/messages", messageRoutes);
app.use("/api/saved-messages", savedMessageRoutes);
app.use("/api/groups", groupRoutes);
app.use("/api/status", statusRoutes);
app.use("/api/calls", callRoutes);
app.use("/api/group-calls", groupCallRoutes);
app.use("/api/group-video-calls", groupVideoCallRoutes);
app.get("/", (req, res) =>
  res
    .status(200)
    .json({ success: true, message: "Man Chat Server is Running" }),
);
app.get("/health", monitoring.health);
app.use("/api", monitoring.notFound);
app.use(monitoring.error);
const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 1024 * 1024,
  cors: { origin, methods: ["GET", "POST"] },
  allowRequest: (req, callback) =>
    callback(null, !req.headers.origin || req.headers.origin === origin),
});
const onlineUsers = new Map();
app.set("io", io);
app.set("onlineUsers", onlineUsers);
const PRESENCE_BATCH_MS = 75;
const TYPING_INTERVAL_MS = 1000;
let presenceRevision = 0;
let privacyRevision = 0;
let presenceTask = null;
const lastPresence = new Map();
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const publishPresence = (viewerId, visible) => {
  if (!onlineUsers.has(viewerId)) return;
  const signature = JSON.stringify(visible);
  if (lastPresence.get(viewerId) === signature) return;
  lastPresence.set(viewerId, signature);
  io.to(viewerId).emit("online_users", visible);
};
const refreshOnlineUsers = () => {
  presenceRevision++;
  if (presenceTask) return presenceTask;
  presenceTask = (async () => {
    while (true) {
      await pause(PRESENCE_BATCH_MS);
      const revision = presenceRevision;
      const ids = [...onlineUsers.keys()].sort();
      try {
        const rows = ids.length
          ? await User.find({ _id: { $in: ids }, isBlocked: { $ne: true } })
              .select({ _id: 1, blockedUsers: 1 })
              .lean()
          : [];
        if (revision !== presenceRevision) continue;
        const blocks = new Map(
          rows.map((row) => [
            String(row._id),
            new Set((row.blockedUsers || []).map((item) => String(item.user))),
          ]),
        );
        for (const viewerId of ids) {
          const own = blocks.get(viewerId);
          const visible = own
            ? ids.filter(
                (id) =>
                  id !== viewerId &&
                  blocks.has(id) &&
                  !own.has(id) &&
                  !blocks.get(id).has(viewerId),
              )
            : [];
          publishPresence(viewerId, visible);
        }
      } catch (error) {
        console.error("Presence Privacy Error:", error.message);
        if (revision !== presenceRevision) continue;
        for (const id of ids) publishPresence(id, []);
      }
      if (revision === presenceRevision) break;
    }
  })().finally(() => {
    presenceTask = null;
  });
  return presenceTask;
};
const presenceWrites = new Map();
const writePresence = (userId, expectedOnline) => {
  const previous = presenceWrites.get(userId) || Promise.resolve();
  const task = previous
    .catch(() => {})
    .then(async () => {
      if (onlineUsers.has(userId) !== expectedOnline) return;
      const fields = expectedOnline
        ? { isOnline: true }
        : { isOnline: false, lastSeen: new Date() };
      await User.updateOne({ _id: userId }, { $set: fields });
    })
    .catch((error) => console.error("Presence Write Error:", error.message));
  presenceWrites.set(userId, task);
  void task.then(() => {
    if (presenceWrites.get(userId) === task) presenceWrites.delete(userId);
  });
  return task;
};
app.set("refreshContactPrivacy", async (firstId, secondId) => {
  const first = String(firstId);
  const second = String(secondId);
  privacyRevision++;
  await Promise.all([
    registerCallEvents.onContactPrivacyChanged(io, first, second),
    registerGroupCallEvents.onContactPrivacyChanged(io, first, second),
    registerGroupVideoCallEvents.onContactPrivacyChanged(io, first, second),
  ]);
  io.to(first).emit("user_typing", { senderId: second, isTyping: false });
  io.to(second).emit("user_typing", { senderId: first, isTyping: false });
  await refreshOnlineUsers();
  io.to(first).to(second).emit("contact_privacy_changed");
});
// SECURITY_STEP_1
io.use(async (socket, next) => {
  try {
    const claims = verifyToken(socket.handshake.auth?.token);
    const user = await User.findById(claims.id)
      .select("_id isBlocked isPhoneVerified sessionVersion")
      .lean();
    if (!allowed(user, claims)) throw Error("Access denied");
    socket.userId = String(user._id);
    socket.data.sessionExpires = claims.exp;
    socket.data.securityClaims = {
      id: claims.id,
      sv: claims.sv,
      exp: claims.exp,
    };
    next();
  } catch {
    next(new Error("Socket authentication failed; please login again"));
  }
});
io.on("connection", (socket) => {
  const expiryTimer = setTimeout(
    () => socket.disconnect(true),
    Math.max(0, socket.data.sessionExpires * 1000 - Date.now()),
  );
  socket.once("disconnect", () => clearTimeout(expiryTimer));
  // SECURITY_STEP_4
  require("./middleware/socketSecurity").install(socket, { User, allowed });
  const userId = socket.userId;
  socket.join(userId);
  registerCallEvents(io, socket);
  registerGroupCallEvents(io, socket);
  registerGroupVideoCallEvents(io, socket);
  const firstSocket = !onlineUsers.has(userId);
  if (firstSocket) onlineUsers.set(userId, new Set());
  onlineUsers.get(userId).add(socket.id);
  lastPresence.delete(userId);
  console.log("User connected:", userId);
  void refreshOnlineUsers();
  if (firstSocket) void writePresence(userId, true);
  let typingSequence = 0;
  let lastTypingTarget = "";
  let lastTypingAt = 0;
  const sendTyping = async (data, isTyping) => {
    try {
      const receiver = data?.receiverId;
      if (!mongoose.isObjectIdOrHexString(receiver)) return;
      const receiverId = String(receiver).toLowerCase();
      if (receiverId === userId || !onlineUsers.has(receiverId)) return;
      const now = Date.now();
      if (
        isTyping &&
        lastTypingTarget === receiverId &&
        now - lastTypingAt < TYPING_INTERVAL_MS
      )
        return;
      if (isTyping) {
        lastTypingTarget = receiverId;
        lastTypingAt = now;
      } else if (lastTypingTarget === receiverId) {
        lastTypingTarget = "";
        lastTypingAt = 0;
      }
      const sequence = ++typingSequence;
      const revision = privacyRevision;
      if (await isEitherBlocked(userId, receiverId)) return;
      if (
        !socket.connected ||
        sequence !== typingSequence ||
        revision !== privacyRevision ||
        !onlineUsers.has(receiverId)
      )
        return;
      io.to(receiverId).emit("user_typing", { senderId: userId, isTyping });
    } catch (error) {
      console.error("Typing Privacy Error:", error.message);
    }
  };
  socket.on("typing", (data) => {
    void sendTyping(data, true);
  });
  socket.on("stop_typing", (data) => {
    void sendTyping(data, false);
  });
  socket.on("disconnect", (reason) => {
    typingSequence++;
    const sockets = onlineUsers.get(userId);
    if (sockets) {
      sockets.delete(socket.id);
      if (sockets.size === 0) {
        onlineUsers.delete(userId);
        lastPresence.delete(userId);
        void writePresence(userId, false);
        void refreshOnlineUsers();
      }
    }
    console.log("User disconnected:", userId, reason);
  });
});
const PORT = runtimeConfig.port;
const lifecycle = createShutdown({ io, mongoose, drain: () => savedCleanupRuntime.drain() });
function stopServer(code = 0) {
  serving = false;
  stopSavedUploadRecovery();
  savedCleanupRuntime.stop();

  void lifecycle.shutdown(code);
}
process.once("SIGTERM", () => stopServer());
process.once("SIGINT", () => stopServer());
const startServer = async () => {
  try {
    await connectDB();
    if (lifecycle.isStopping()) return;
    await verifySavedCleanupIndexes();
    if (lifecycle.isStopping()) return;
    await registerCallEvents.recoverStaleCalls();
    await registerGroupCallEvents.recoverStaleCalls();
    await require("./models/GroupVideoCall").init();
    await registerGroupVideoCallEvents.recoverStaleCalls();
    if (lifecycle.isStopping()) return;
    await listen(server, PORT);
    server.on("error", () => {
      console.error("HTTP server error");
      stopServer(1);
    });
    if (lifecycle.isStopping()) return;
    startStatusCleanup();

    // Start non-destructive saved upload recovery.
    startSavedUploadRecovery();
    savedCleanupRuntime.start();
    serving = true;
    console.log(`Man Chat Server running on port ${PORT}`);
    console.log("Socket.IO is ready");
  } catch (error) {
    console.error(
      error?.code === "EADDRINUSE"
        ? "Server startup failed: port already in use"
        : "Server startup failed (check configuration and database)",
    );
    stopServer(1);
  }
};
startServer();
