import ActualEncryptedChat from "./ActualEncryptedChat.jsx";
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import { fetchPrivateMedia } from "./privateMedia";
import "./Profile.css";
import "./Reaction.css";
import "./EditMessage.css";
import "./StarredMessages.css";
import "./PinnedChats.css";
import "./ArchivedChats.css";
import "./MuteChats.css";
import "./BlockedUsers.css";
import ChatSearch from "./ChatSearch";
import VoiceCall from "./VoiceCall";
import GroupVoiceCall from "./GroupVoiceCall";
import GroupVideoCall from "./GroupVideoCall.jsx";
import CallHistory, { CallHistoryBoundary } from "./CallHistory.jsx";
const GroupChat = lazy(() => import("./GroupChat"));
const StatusPanel = lazy(() => import("./StatusPanel"));
import "./ChatSearch.css";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";
const DEFAULT_IMAGE = "https://cdn-icons-png.flaticon.com/512/149/149071.png";

const getId = (value) => {
  if (!value) return "";
  if (typeof value === "object") return String(value._id || value.id || "");
  return String(value);
};

// Expiration is evaluated at the moment a message arrives, not just on render.
const isMuteActive = (chat, now = Date.now()) => Boolean(
  chat && (chat.isPermanent === true || Date.parse(chat.mutedUntil) > now)
);
const hideContactDetails = contact => contact ? {
  ...contact, profilePicture: "", about: "", isOnline: false, lastSeen: null,
} : contact;
const EDIT_WINDOW_MS = 15 * 60 * 1000;
const canEditMessage = (message, userId, now = Date.now()) => {
  const created = Date.parse(message?.createdAt);
  return Boolean(message?._id && getId(message.sender) === userId &&
    !message.isDeletedForEveryone && !message.attachment &&
    (!message.messageType || message.messageType === "text") &&
    Number.isFinite(created) && now - created < EDIT_WINDOW_MS);
};

// Retain a newer edit if a slower HTTP response arrives later.
const mergeMessageEdit = (message, update) => {
  if (!message || message.isDeletedForEveryone) return message;
  const oldTime = Date.parse(message.editedAt);
  const newTime = Date.parse(update.editedAt);
  if (Number.isFinite(oldTime) && oldTime > newTime) return message;
  return { ...message, text: update.text, isEdited: true, editedAt: update.editedAt };
};
const mergeEditIntoMessages = (messages, update) => messages.map(message => {
  if (getId(message._id) === update.messageId) return mergeMessageEdit(message, update);
  if (getId(message.replyTo) === update.messageId && typeof message.replyTo === "object" && !message.isDeletedForEveryone) {
    return { ...message, replyTo: mergeMessageEdit(message.replyTo, update) };
  }
  return message;
});

const REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

const MessageReactions = ({ item, currentUserId, open, pending, onToggle, onReact }) => {
  if (item.isDeletedForEveryone) return null;
  const reactions = Array.isArray(item.reactions) ? item.reactions : [];
  const ownEmoji = reactions.find(reaction => getId(reaction.user) === currentUserId)?.emoji;
  const counts = REACTION_EMOJIS.map(emoji => ({
    emoji,
    count: reactions.filter(reaction => reaction.emoji === emoji).length,
  })).filter(reaction => reaction.count > 0);

  return (
    <div className="reaction-control" data-reaction-control>
      <button type="button" className="reaction-toggle" aria-label="Choose message reaction"
        aria-expanded={open} disabled={pending} onClick={onToggle}>
        ☺ React
      </button>
      {counts.length > 0 && (
        <div className="reaction-summary" aria-label="Message reactions">
          {counts.map(({ emoji, count }) => (
            <button key={emoji} type="button"
              className={`reaction-chip${ownEmoji === emoji ? " reaction-selected" : ""}`}
              aria-pressed={ownEmoji === emoji}
              aria-label={`${emoji} ${count} reaction${count === 1 ? "" : "s"}${ownEmoji === emoji ? ", remove your reaction" : ", react"}`}
              disabled={pending} onClick={() => onReact(emoji)}>
              <span>{emoji}</span><span>{count}</span>
            </button>
          ))}
        </div>
      )}
      {open && (
        <div className="reaction-picker" role="group" aria-label="Choose an emoji">
          {REACTION_EMOJIS.map(emoji => (
            <button key={emoji} type="button" disabled={pending}
              className={ownEmoji === emoji ? "reaction-selected" : ""}
              aria-label={`${ownEmoji === emoji ? "Remove" : "React with"} ${emoji}`}
              aria-pressed={ownEmoji === emoji} onClick={() => onReact(emoji)}>
              {emoji}
            </button>
          ))}
        </div>
      )}
      {pending && <span className="reaction-saving" role="status">Updating…</span>}
    </div>
  );
};

// Private media: JWT is sent only to the backend; object URLs are local.
const MediaMessage = React.memo(({ item, authToken, searchWord = "" }) => {
  const type = item.messageType;
  const id = getId(item._id);
  const name = item.attachment?.fileName || "Attachment";
  const isPdf = type === "document" && (
    item.attachment?.mimeType === "application/pdf" || /\.pdf$/i.test(name)
  );
  const [attempt, setAttempt] = useState(() => (type === "image" && typeof IntersectionObserver === "undefined" ? 1 : 0));
  const mediaKey = `${id}:${attempt}`;
  const [mediaState, setMediaState] = useState({ key: "", src: "", error: "" });
  const container = useRef(null);
  const src = mediaState.key === mediaKey ? mediaState.src : "";
  const error = attempt && id ? (!authToken ? "Please log in again to access this file" : (mediaState.key === mediaKey ? mediaState.error : "")) : "";

  useEffect(() => {
    // Only images auto-load near the viewport. Large files and audio load on demand.
    if (type !== "image" || !container.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setAttempt(1);
        observer.disconnect();
      }
    }, { rootMargin: "100px 0px" });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [type, id, isPdf, item.isVoiceMessage]);

  useEffect(() => {
    if (!attempt || !id || !authToken) return;
    const controller = new AbortController();
    let url = "";
    const load = async () => {
      try {
        let blob = await fetchPrivateMedia(`${API_URL}/api/messages/media/${encodeURIComponent(id)}`, authToken, {
          signal: controller.signal, priority: type !== "image",
        });
        if (!blob.size) throw new Error("The file is empty");
        if (isPdf) {
          const header = await blob.slice(0, 1024).text();
          if (!header.includes("%PDF-")) {
            throw new Error("The server did not return a valid PDF file");
          }
          if (blob.type !== "application/pdf") {
            blob = new Blob([blob], { type: "application/pdf" });
          }
        }
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setMediaState({ key: mediaKey, src: url, error: "" });
      } catch (err) {
        if (!controller.signal.aborted) setMediaState({ key: mediaKey, src: "", error: err.message || "Could not load media" });
      }
    };
    load();
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, authToken, attempt, isPdf, type, mediaKey]);
  return (
    <div className="chat-media" ref={container}>
      <small className="chat-media-name">{item.isVoiceMessage ? `🎙️ Voice message${item.duration > 0 ? ` · ${Math.floor(item.duration / 60)}:${String(Math.floor(item.duration % 60)).padStart(2, "0")}` : ""}` : <ChatSearch.Highlight text={name} query={searchWord} />}</small>
      {error ? (
        <div>
          <small role="alert">{error}</small>
          <button type="button" onClick={() => setAttempt(n => n + 1)}>Retry</button>
        </div>
      ) : !src ? (
        attempt ? <small>Loading media...</small> : (
          <button type="button" onClick={() => setAttempt(1)}>Load {isPdf ? "PDF" : type}</button>
        )
      ) : (
        <>
          {type === "image" && <img src={src} alt={name} className="chat-media-image" loading="lazy" decoding="async" />}
          {type === "video" && <video src={src} controls preload="metadata" className="chat-media-video" />}
          {type === "audio" && <audio src={src} controls preload="metadata" />}
          {isPdf && (
            <a className="chat-media-download" href={src} target="_blank" rel="noopener noreferrer">
              Open PDF ↗
            </a>
          )}
          <a className="chat-media-download" href={src} download={isPdf && !/\.pdf$/i.test(name) ? `${name}.pdf` : name}>
            ↓ Download {isPdf ? "PDF" : "file"}
          </a>
          <button type="button" onClick={() => { setMediaState({ key: "", src: "", error: "" }); setAttempt(0); }}>Close media</button>
        </>
      )}
    </div>
  );
});

const Profile = ({ user, onLogout, notificationControl }) => {
  const currentUserId = getId(user?._id || user?.id);

  const [showCalls, setShowCalls] = useState(false);
  const [showGroupChat, setShowGroupChat] = useState(false);
  const [showStatus, setShowStatus] = useState(false);
  const [search, setSearch] = useState("");
  const [users, setUsers] = useState([]);
  const [recentChats, setRecentChats] = useState([]);
  const [pinnedChats, setPinnedChats] = useState([]);
  const [pinsLoading, setPinsLoading] = useState(true);
  const [pinsReady, setPinsReady] = useState(false);
  const [pinsError, setPinsError] = useState("");
  const [pinPending, setPinPending] = useState("");
  const [archivedChats, setArchivedChats] = useState([]);
  const [archiveReady, setArchiveReady] = useState(false);
  const [archiveLoading, setArchiveLoading] = useState(true);
  const [archiveError, setArchiveError] = useState("");
  const [archivePending, setArchivePending] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [archiveSearch, setArchiveSearch] = useState("");
  const [mutedChats, setMutedChats] = useState([]);
  const [muteReady, setMuteReady] = useState(false);
  const [muteLoading, setMuteLoading] = useState(true);
  const [muteError, setMuteError] = useState("");
  const [mutePending, setMutePending] = useState("");
  const [muteTarget, setMuteTarget] = useState(null);
  const [muteDuration, setMuteDuration] = useState("8h");
  const [muteClock, setMuteClock] = useState(Date.now);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [soundError, setSoundError] = useState("");
  const muteRef = useRef({ ready: false, chats: [] });
  const muteRequest = useRef(0);
  const muteMutation = useRef(null);
  const audioContextRef = useRef(null);
  const soundWanted = useRef(false);
  const soundGeneration = useRef(0);
  const notifiedMessages = useRef(new Set());
  const archiveRequest = useRef(0);
  const archiveMutation = useRef(null);
  const pinsRequest = useRef(0);
  const pinMutation = useRef(null);
  const [recentLoading, setRecentLoading] = useState(true);
  const [recentError, setRecentError] = useState("");
  const recentRequest = useRef(0);
  const recentWork = useRef({ timer: null, controller: null, queued: false, enabled: true });
  const [selectedUser, setSelectedUser] = useState(null);
  const onlineUsersRef = useRef(new Set());
  const [blockedContacts, setBlockedContacts] = useState([]);
  const [blockReady, setBlockReady] = useState(false);
  const [blockError, setBlockError] = useState("");
  const [blockPending, setBlockPending] = useState("");
  const [showBlockedContacts, setShowBlockedContacts] = useState(false);
  const [privacyRevision, setPrivacyRevision] = useState(0);
  const blockedRef = useRef({ ready: false, ids: new Set() });
  const blockRequest = useRef(0);
  const blockMutation = useRef(null);
  const privacyGeneration = useRef(0);
  const blockedIds = new Set(blockedContacts.map(contact => getId(contact.user)));
  const selectedBlocked = blockedIds.has(getId(selectedUser?._id));
  const maySendTo = id => blockedRef.current.ready && Boolean(id) && !blockedRef.current.ids.has(id);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [messages, setMessages] = useState([]);
  const [showChatSearch, setShowChatSearch] = useState(false);
  const [chatSearchRevision, setChatSearchRevision] = useState(0);
  const [chatSearchWord, setChatSearchWord] = useState("");
  const [showStarred, setShowStarred] = useState(false);
  const [starredMessages, setStarredMessages] = useState([]);
  const [starSearch, setStarSearch] = useState("");
  const [starLoading, setStarLoading] = useState(false);
  const [starError, setStarError] = useState("");
  const [starRevision, setStarRevision] = useState(0);
  const [pendingStars, setPendingStars] = useState([]);
  const starRequests = useRef(new Map());
  const starHistory = useRef(null);
  const [jumpTarget, setJumpTarget] = useState(null);
  const [highlightId, setHighlightId] = useState("");
  const [jumpError, setJumpError] = useState("");
  const [openReactionId, setOpenReactionId] = useState("");
  const [pendingReactionIds, setPendingReactionIds] = useState([]);
  const reactionRequests = useRef(new Map());
  const reactionHistory = useRef(null);

  useEffect(() => {
    const t = setTimeout(() => setOpenReactionId(""), 0);
    return () => clearTimeout(t);
  }, [selectedUser?._id, currentUserId]);

  useEffect(() => {
    if (!openReactionId) return;
    const closeOutside = (event) => {
      if (!event.target.closest?.("[data-reaction-control]")) setOpenReactionId("");
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setOpenReactionId("");
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [openReactionId]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [newMessage, setNewMessage] = useState("");
  const [replyTo, setReplyTo] = useState(null);
  const [editing, setEditing] = useState(null);
  const [editText, setEditText] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [editClock, setEditClock] = useState(() => Date.now());
  const editRequestRef = useRef(null);
  const editHistory = useRef(null);

  useEffect(() => {
    if (!selectedUser?._id) return;
    // Schedule a refresh when the next editable message expires.
    const now = Date.now();
    const deadlines = messages.filter(message => canEditMessage(message, currentUserId, now))
      .map(message => Date.parse(message.createdAt) + EDIT_WINDOW_MS);
    if (!deadlines.length) return;
    const timer = setTimeout(() => setEditClock(Date.now()), Math.max(1, Math.min(...deadlines) - now + 10));
    return () => clearTimeout(timer);
  }, [messages, selectedUser?._id, currentUserId, editClock]);

  useEffect(() => {
    editRequestRef.current = null;
    const t = setTimeout(() => {
      setEditing(null);
      setEditText("");
      setEditError("");
      setEditSaving(false);
      setEditClock(Date.now());
    }, 0);
    return () => clearTimeout(t);
  }, [selectedUser?._id, currentUserId]);
  const [messageToForward, setMessageToForward] = useState(null);
  const [forwarding, setForwarding] = useState(false);
  const [forwardSearch, setForwardSearch] = useState("");
  const [forwardUsers, setForwardUsers] = useState([]);
  const [forwardLoading, setForwardLoading] = useState(false);
  const [forwardSearchError, setForwardSearchError] = useState("");
  const [forwardError, setForwardError] = useState("");
  const [forwardReceiver, setForwardReceiver] = useState(null);
  const forwardingRef = useRef(false);
  const activeChatIdRef = useRef("");
  const forwardSourceId = getId(messageToForward?._id);
  const [sending, setSending] = useState(false);
  const [mediaFile, setMediaFile] = useState(null);
  const [isVoiceAttachment, setIsVoiceAttachment] = useState(false);
  const [mediaAsset, setMediaAsset] = useState(null);
  const mediaInputRef = useRef(null);
  const mediaSendingRef = useRef(false);
  const voiceFileRef = useRef(null);
  const recordingRef = useRef(null);
  const [recordingStatus, setRecordingStatus] = useState("idle");
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voiceAsset, setVoiceAsset] = useState(null);
  const mediaPreview = mediaAsset?.file === mediaFile ? mediaAsset.url : "";
  const voicePreview = voiceAsset?.file === mediaFile ? voiceAsset.url : "";

  useEffect(() => {
    if (!mediaFile || voiceFileRef.current !== mediaFile) return;
    const url = URL.createObjectURL(mediaFile);
    const t = setTimeout(() => setVoiceAsset({ file: mediaFile, url }), 0);
    return () => { clearTimeout(t); URL.revokeObjectURL(url); };
  }, [mediaFile]);

  // A recording session owns its stream, recorder and timer.
  const releaseRecording = (session) => {
    clearInterval(session.timer);
    session.stream?.getTracks().forEach(track => track.stop());
  };

  const cancelRecording = useCallback((updateUI = true) => {
    const session = recordingRef.current;
    recordingRef.current = null;
    if (session) {
      session.cancelled = true;
      if (session.recorder && session.recorder.state !== "inactive") {
        try { session.recorder.stop(); } catch { /* already stopped */ }
      }
      releaseRecording(session);
    }
    if (updateUI) {
      setRecordingStatus("idle");
      setRecordingSeconds(0);
    }
  }, []);

  useEffect(() => () => cancelRecording(false), [currentUserId, cancelRecording]);

  const stopVoiceRecording = () => {
    const session = recordingRef.current;
    if (!session?.recorder || session.recorder.state !== "recording") return;
    clearInterval(session.timer);
    setRecordingStatus("stopping");
    session.recorder.stop();
  };

  const startVoiceRecording = async () => {
    const receiverId = getId(selectedUser?._id);
    if (!maySendTo(receiverId) || recordingRef.current || sending || mediaSendingRef.current || mediaFile || newMessage.trim() || replyTo) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setChatError("Microphone recording requires a supported browser on HTTPS or localhost.");
      return;
    }
    const mimeType = ["audio/webm;codecs=opus", "audio/webm"].find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType) {
      setChatError("WebM audio recording is not supported. Please use Chrome or Edge.");
      return;
    }
    const session = { receiverId, stream: null, recorder: null, timer: null, cancelled: false, chunks: [], bytes: 0 };
    recordingRef.current = session;
    setRecordingStatus("requesting");
    setRecordingSeconds(0);
    setChatError("");
    stopTyping();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (recordingRef.current !== session || activeChatIdRef.current !== receiverId) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      session.stream = stream;
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 });
      session.recorder = recorder;
      recorder.ondataavailable = (event) => {
        if (session.cancelled || !event.data.size) return;
        session.bytes += event.data.size;
        if (session.bytes > 10 * 1024 * 1024) {
          if (recordingRef.current === session) {
            cancelRecording();
            setChatError("Voice message exceeds 10 MB.");
          }
          return;
        }
        session.chunks.push(event.data);
      };
      recorder.onerror = () => {
        if (recordingRef.current !== session) return;
        cancelRecording();
        setChatError("Microphone recording failed. Please try again.");
      };
      recorder.onstop = () => {
        releaseRecording(session);
        if (session.cancelled || recordingRef.current !== session) return;
        recordingRef.current = null;
        setRecordingStatus("idle");
        setRecordingSeconds(0);
        if (activeChatIdRef.current !== receiverId) return;
        const file = new File(session.chunks, `voice-${Date.now()}.webm`, { type: "audio/webm" });
        if (!file.size || file.size > 10 * 1024 * 1024) {
          setChatError("Recording is empty or exceeds 10 MB.");
          return;
        }
        voiceFileRef.current = file;
        setIsVoiceAttachment(true);
        setReplyTo(null);
        setMediaFile(file);
      };
      let startedAt = 0;
      recorder.onstart = () => {
        startedAt = Date.now();
      };
      recorder.start(250);
      setRecordingStatus("recording");
      session.timer = setInterval(() => {
        if (recordingRef.current !== session) return;
        if (!startedAt) startedAt = Date.now();
        const seconds = Math.min(120, Math.floor((Date.now() - startedAt) / 1000));
        setRecordingSeconds(seconds);
        if (seconds >= 120) stopVoiceRecording();
      }, 250);
    } catch (err) {
      if (recordingRef.current !== session) return;
      cancelRecording();
      setChatError(err.name === "NotAllowedError" ? "Allow microphone permission and try again." : (err.message || "Could not access microphone"));
    }
  };

  useEffect(() => {
    if (!mediaFile?.type.startsWith("image/")) return;
    const url = URL.createObjectURL(mediaFile);
    const t = setTimeout(() => setMediaAsset({ file: mediaFile, url }), 0);
    return () => { clearTimeout(t); URL.revokeObjectURL(url); };
  }, [mediaFile]);
  const [chatError, setChatError] = useState("");

  const [selectedPhoto, setSelectedPhoto] = useState(null);
  const [preview, setPreview] = useState(user?.profilePicture || "");
  const [uploading, setUploading] = useState(false);
  const [profileMessage, setProfileMessage] = useState("");
  const [showProfile, setShowProfile] = useState(false);
  const [showSelectedProfile, setShowSelectedProfile] = useState(false);

  const messagesEndRef = useRef(null);
  const keepChatAtBottom = useRef(true);
  const previewUrlRef = useRef(null);
  const socketRef = useRef(null);
  const [callSocket, setCallSocket] = useState(null);
  const voiceCallRef = useRef(null);
  const groupVoiceCallRef = useRef(null);
  const groupVideoCallRef = useRef(null);
  const actionsRef = useRef({});
  const [typingUsers, setTypingUsers] = useState({});
  const incomingTypingTimers = useRef(new Map());
  const outgoingTypingTimer = useRef(null);
  const typingReceiver = useRef("");
  const lastTypingEmit = useRef(0);

  const stopTyping = () => {
    clearTimeout(outgoingTypingTimer.current);
    if (typingReceiver.current && socketRef.current?.connected) {
      socketRef.current.emit("stop_typing", {
        receiverId: typingReceiver.current,
      });
    }
    typingReceiver.current = "";
    lastTypingEmit.current = 0;
  };

  const handleMessageChange = (event) => {
    const value = event.target.value;
    const receiverId = getId(selectedUser?._id);
    if (!maySendTo(receiverId)) return;
    setNewMessage(value);
    if (!value.trim() || !receiverId || !socketRef.current?.connected) {
      stopTyping();
      return;
    }
    if (typingReceiver.current !== receiverId) stopTyping();
    typingReceiver.current = receiverId;
    const now = Date.now();
    if (now - lastTypingEmit.current >= 500) {
      socketRef.current.emit("typing", { receiverId });
      lastTypingEmit.current = now;
    }
    clearTimeout(outgoingTypingTimer.current);
    outgoingTypingTimer.current = setTimeout(stopTyping, 2000);
  };

  const token = () => localStorage.getItem("token");

  // The server is authoritative. This list contains only the current user's blocks.
  const fetchBlockedContacts = async () => {
    const authToken = token();
    if (!currentUserId || !authToken) return;
    const request = ++blockRequest.current;
    const valid = () => request === blockRequest.current && token() === authToken;
    try {
      const response = await fetch(`${API_URL}/api/messages/blocked`, {
        headers: { Authorization: `Bearer ${authToken}` }, cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.data)) throw new Error(data.message || "Could not load blocked contacts");
      if (!valid()) return;
      blockedRef.current = { ready: true, ids: new Set(data.data.map(contact => getId(contact.user))) };
      setBlockedContacts(data.data);
      setBlockReady(true);
      setBlockError("");
    } catch (err) {
      if (valid()) {
        blockedRef.current.ready = false;
        setBlockReady(false);
        setBlockError(err.message || "Could not load blocked contacts");
      }
    }
  };

  // Remove stale contact details immediately, then reload permitted data.
  const refreshPrivacy = () => {
    privacyGeneration.current++;
    recentRequest.current++;
    recentWork.current.controller?.abort();
    setUsers(previous => previous.map(hideContactDetails));
    setRecentChats(previous => previous.map(hideContactDetails));
    setSelectedUser(previous => hideContactDetails(previous));
    setForwardUsers([]);
    setForwardReceiver(null);
    setStarredMessages(previous => previous.map(message => ({ ...message,
      sender: typeof message.sender === "object" ? hideContactDetails(message.sender) : message.sender,
      receiver: typeof message.receiver === "object" ? hideContactDetails(message.receiver) : message.receiver,
    })));
    setTypingUsers({});
    setPrivacyRevision(previous => previous + 1);
    setStarRevision(previous => previous + 1);
    fetchRecentChats();
  };

  const changeBlock = async (person, action) => {
    const id = getId(person?._id || person?.user);
    const authToken = token();
    if (!id || !authToken || !blockedRef.current.ready || blockMutation.current) return;
    if (action === "block" && !window.confirm(`Block ${person.name || "this contact"}? New messages between both accounts will be stopped.`)) return;
    const operation = {};
    blockMutation.current = operation;
    const valid = () => blockMutation.current === operation && token() === authToken;
    setBlockPending(id);
    setBlockError("");
    try {
      const response = await fetch(`${API_URL}/api/messages/block/${encodeURIComponent(id)}`, {
        method: "PATCH", headers: { Authorization: `Bearer ${authToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Could not change block setting");
      if (!valid()) return;
      if (action === "block") blockedRef.current.ids.add(id);
      else blockedRef.current.ids.delete(id);
      refreshPrivacy();
      await fetchBlockedContacts();
    } catch (err) {
      if (valid()) {
        await fetchBlockedContacts();
        if (valid()) setBlockError(err.message || "Could not change block setting");
      }
    } finally {
      if (valid()) { blockMutation.current = null; setBlockPending(""); }
    }
  };

  useEffect(() => {
    const reqRef = blockRequest;
    blockedRef.current = { ready: false, ids: new Set() };
    const t = setTimeout(() => {
      setBlockedContacts([]); setBlockReady(false); setBlockError(""); setBlockPending("");
      setShowBlockedContacts(false);
      actionsRef.current.fetchBlockedContacts?.();
    }, 0);
    return () => { clearTimeout(t); reqRef.current++; blockMutation.current = null; blockedRef.current = { ready: false, ids: new Set() }; };
  }, [currentUserId]);

  // Reload the active contact using the existing privacy-filtered search endpoint.
  const selectedContactQuery = selectedUser?.phone || selectedUser?.name || "";
  useEffect(() => {
    const id = getId(selectedUser?._id);
    const query = selectedContactQuery;
    const authToken = token();
    if (!id || !query || !authToken) return;
    const controller = new AbortController();
    const generation = privacyGeneration.current;
    (async () => {
      try {
        const response = await fetch(`${API_URL}/api/users/search?search=${encodeURIComponent(query)}`, {
          headers: { Authorization: `Bearer ${authToken}` }, signal: controller.signal, cache: "no-store",
        });
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.users)) throw new Error("Could not refresh contact");
        const contact = data.users.find(item => getId(item._id) === id);
        if (controller.signal.aborted || generation !== privacyGeneration.current || token() !== authToken) return;
        setSelectedUser(previous => getId(previous?._id) === id ? {
          ...hideContactDetails(previous), ...(contact || {}),
          isOnline: !blockedRef.current.ids.has(id) && onlineUsersRef.current.has(id),
        } : previous);
      } catch {
        if (!controller.signal.aborted && generation === privacyGeneration.current && token() === authToken)
          setSelectedUser(previous => getId(previous?._id) === id ? hideContactDetails(previous) : previous);
      }
    })();
    return () => controller.abort();
  }, [selectedUser?._id, selectedContactQuery, privacyRevision, currentUserId]);

  useEffect(() => {
    if (!selectedBlocked) return;
    const t = setTimeout(() => {
      cancelRecording();
      actionsRef.current.stopTyping?.();
      setReplyTo(null);
      setIsVoiceAttachment(false);
      setMediaFile(null);
      voiceFileRef.current = null;
      setNewMessage("");
      actionsRef.current.cancelEdit?.();
    }, 0);
    return () => clearTimeout(t);
  }, [selectedBlocked, selectedUser?._id, cancelRecording]);

  // Private mute settings, shared by the UI and incoming-message handler.
  const applyMuteList = (chats) => {
    muteRef.current = { ready: true, chats };
    setMutedChats(chats);
    setMuteReady(true);
    setMuteClock(Date.now());
    setMuteError("");
  };

  const fetchMutedChats = async () => {
    const authToken = token();
    if (!currentUserId || !authToken) return;
    const request = ++muteRequest.current;
    const isCurrent = () => request === muteRequest.current && token() === authToken;
    setMuteLoading(true);
    try {
      const response = await fetch(`${API_URL}/api/messages/muted`, {
        headers: { Authorization: `Bearer ${authToken}` }, cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.data)) throw new Error(data.message || "Could not load mute settings");
      if (isCurrent()) applyMuteList(data.data);
    } catch (err) {
      if (isCurrent()) {
        muteRef.current.ready = false;
        setMuteReady(false);
        setMuteError(err.message || "Could not load mute settings");
      }
    } finally {
      if (isCurrent()) setMuteLoading(false);
    }
  };

  useEffect(() => {
    const reqRef = muteRequest;
    const soundRef = soundGeneration;
    muteRef.current = { ready: false, chats: [] };
    soundWanted.current = false;
    notifiedMessages.current.clear();
    muteMutation.current = null;
    const t = setTimeout(() => {
      setMutedChats([]);
      setMuteReady(false);
      setMuteLoading(true);
      setMuteError("");
      setMutePending("");
      setMuteTarget(null);
      setSoundEnabled(false);
      setSoundError("");
      actionsRef.current.fetchMutedChats?.();
    }, 0);
    return () => {
      clearTimeout(t);
      reqRef.current++;
      muteMutation.current = null;
      muteRef.current = { ready: false, chats: [] };
      soundWanted.current = false;
      soundRef.current++;
      const ctx = audioContextRef.current;
      audioContextRef.current = null;
      if (ctx && ctx.state !== "closed") ctx.close().catch(() => {});
    };
  }, [currentUserId]);

  // Refresh the indicator when the earliest active timed mute expires.
  useEffect(() => {
    const now = Date.now();
    const deadlines = mutedChats.filter(chat => !chat.isPermanent && isMuteActive(chat, now))
      .map(chat => Date.parse(chat.mutedUntil));
    if (!deadlines.length) return;
    const timer = setTimeout(() => setMuteClock(Date.now()), Math.max(1, Math.min(...deadlines) - now + 5));
    return () => clearTimeout(timer);
  }, [mutedChats, muteClock]);

  const activeMuteById = new Map(mutedChats.filter(chat => isMuteActive(chat, muteClock))
    .map(chat => [getId(chat.user), chat]));

  const openMuteSettings = (person) => {
    if (!muteReady || muteMutation.current) return;
    setMuteDuration("8h");
    setMuteTarget({ _id: getId(person._id), name: person.name || "Chat" });
  };

  const saveMuteSettings = async (duration) => {
    const id = getId(muteTarget?._id);
    const authToken = token();
    if (!id || !authToken || !muteReady || muteMutation.current) return;
    const operation = {};
    muteMutation.current = operation;
    const isCurrent = () => muteMutation.current === operation && token() === authToken;
    setMutePending(id);
    setMuteError("");
    // While settings are being changed, avoid playing a stale notification.
    try {
      const response = await fetch(`${API_URL}/api/messages/mute/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${authToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ duration }),
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.data?.mutedChats)) throw new Error(data.message || "Could not update mute settings");
      if (!isCurrent()) return;
      await fetchMutedChats();
      if (isCurrent()) setMuteTarget(null);
    } catch (err) {
      if (isCurrent()) {
        await fetchMutedChats();
        if (isCurrent()) setMuteError(err.message || "Could not update mute settings");
      }
    } finally {
      if (isCurrent()) {
        muteMutation.current = null;
        setMutePending("");
      }
    }
  };

  // Browsers require a user gesture to enable audible notifications.
  const toggleNotificationSound = async () => {
    const generation = ++soundGeneration.current;
    if (soundWanted.current) {
      soundWanted.current = false;
      setSoundEnabled(false);
      return;
    }
    soundWanted.current = true;
    setSoundError("");
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) throw new Error("Notification sound is not supported in this browser.");
      let ctx = audioContextRef.current;
      if (!ctx || ctx.state === "closed") {
        ctx = new AudioContext();
        audioContextRef.current = ctx;
      }
      if (ctx.state !== "running") await ctx.resume();
      if (generation !== soundGeneration.current) return;
      if (ctx.state !== "running") throw new Error("Browser blocked sound. Try again.");
      setSoundEnabled(true);
    } catch (err) {
      if (generation !== soundGeneration.current) return;
      soundWanted.current = false;
      setSoundEnabled(false);
      setSoundError(err.message || "Could not enable notification sound");
    }
  };

  const notifyIncomingMessage = (messageId, senderId) => {
    if (!messageId || notifiedMessages.current.has(messageId)) return;
    notifiedMessages.current.add(messageId);
    if (notifiedMessages.current.size > 500) notifiedMessages.current.delete(notifiedMessages.current.values().next().value);
    const settings = muteRef.current;
    if (!blockedRef.current.ready || blockedRef.current.ids.has(senderId) || !settings.ready || muteMutation.current || !soundWanted.current ||
        settings.chats.some(chat => getId(chat.user) === senderId && isMuteActive(chat))) return;
    const ctx = audioContextRef.current;
    if (!ctx || ctx.state !== "running") return;
    try {
      const tone = ctx.createOscillator();
      const gain = ctx.createGain();
      const now = ctx.currentTime;
      tone.type = "sine";
      tone.frequency.setValueAtTime(660, now);
      tone.frequency.setValueAtTime(880, now + 0.08);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      tone.connect(gain);
      gain.connect(ctx.destination);
      tone.onended = () => { tone.disconnect(); gain.disconnect(); };
      tone.start(now);
      tone.stop(now + 0.2);
    } catch (err) { console.warn("Notification sound unavailable", err); }
  };

  // Pinned chats are private to the authenticated user.
  const fetchPinnedChats = async () => {
    const authToken = token();
    if (!currentUserId || !authToken) return;
    const request = ++pinsRequest.current;
    const isCurrent = () => request === pinsRequest.current && token() === authToken;
    setPinsLoading(true);
    try {
      const response = await fetch(`${API_URL}/api/messages/pinned`, {
        headers: { Authorization: `Bearer ${authToken}` },
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.data)) {
        throw new Error(data.message || "Could not load pinned chats");
      }
      if (!isCurrent()) return;
      setPinnedChats(data.data);
      setPinsReady(true);
      setPinsError("");
    } catch (error) {
      if (isCurrent()) setPinsError(error.message || "Could not load pinned chats");
    } finally {
      if (isCurrent()) setPinsLoading(false);
    }
  };

  useEffect(() => {
    const reqRef = pinsRequest;
    pinMutation.current = null;
    const t = setTimeout(() => {
      setPinnedChats([]);
      setPinsReady(false);
      setPinsError("");
      setPinsLoading(true);
      setPinPending("");
      actionsRef.current.fetchPinnedChats?.();
    }, 0);
    return () => {
      clearTimeout(t);
      reqRef.current++;
      pinMutation.current = null;
    };
  }, [currentUserId]);

  // Load private archive settings and ignore outdated requests.
  const fetchArchivedChats = async () => {
    const authToken = token();
    if (!currentUserId || !authToken) return;
    const request = ++archiveRequest.current;
    const isCurrent = () => request === archiveRequest.current && token() === authToken;
    setArchiveLoading(true);
    try {
      const response = await fetch(`${API_URL}/api/messages/archived`, {
        headers: { Authorization: `Bearer ${authToken}` },
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.data)) {
        throw new Error(data.message || "Could not load archived chats");
      }
      if (!isCurrent()) return;
      setArchivedChats(data.data);
      setArchiveReady(true);
      setArchiveError("");
    } catch (err) {
      if (isCurrent()) setArchiveError(err.message || "Could not load archived chats");
    } finally {
      if (isCurrent()) setArchiveLoading(false);
    }
  };

  useEffect(() => {
    const reqRef = archiveRequest;
    archiveMutation.current = null;
    const t = setTimeout(() => {
      setArchivedChats([]);
      setArchiveReady(false);
      setArchiveLoading(true);
      setArchiveError("");
      setArchivePending("");
      setShowArchived(false);
      setArchiveSearch("");
      actionsRef.current.fetchArchivedChats?.();
    }, 0);
    return () => {
      clearTimeout(t);
      reqRef.current++;
      archiveMutation.current = null;
    };
  }, [currentUserId]);

  const toggleArchiveChat = async (person) => {
    const id = getId(person?._id);
    const authToken = token();
    if (!id || !authToken || id === currentUserId || !archiveReady ||
        archiveMutation.current || pinMutation.current) return;
    const request = {};
    archiveMutation.current = request;
    setArchivePending(id);
    setArchiveError("");
    const isCurrent = () => archiveMutation.current === request && token() === authToken;
    try {
      const response = await fetch(`${API_URL}/api/messages/archive/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.data?.archivedChats) || !Array.isArray(data.data?.pinnedChats)) {
        throw new Error(data.message || "Could not update archived chat");
      }
      if (!isCurrent()) return;
      // Fetch both private lists: archiving also removes a pin.
      await Promise.all([fetchArchivedChats(), fetchPinnedChats()]);
    } catch (err) {
      if (isCurrent()) {
        await Promise.all([fetchArchivedChats(), fetchPinnedChats()]);
        if (isCurrent()) setArchiveError(err.message || "Could not update archived chat");
      }
    } finally {
      if (archiveMutation.current === request) {
        archiveMutation.current = null;
        setArchivePending("");
      }
    }
  };

  const togglePinChat = async (person) => {
    const id = getId(person?._id);
    const authToken = token();
    if (!id || !authToken || id === currentUserId || !pinsReady || !archiveReady || pinMutation.current || archiveMutation.current || archivedChats.some(chat => getId(chat.user) === id)) return;
    const request = {};
    pinMutation.current = request;
    setPinPending(id);
    setPinsError("");
    try {
      const response = await fetch(`${API_URL}/api/messages/pin/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.data?.pinnedChats)) {
        throw new Error(data.message || "Could not update pinned chat");
      }
      if (pinMutation.current !== request || token() !== authToken) return;
      // Read authoritative state again, including changes from other devices.
      await fetchPinnedChats();
    } catch (error) {
      if (pinMutation.current === request && token() === authToken) {
        // A failed network response may still have reached the server.
        await fetchPinnedChats();
        if (pinMutation.current === request && token() === authToken) {
          setPinsError(error.message || "Could not update pinned chat");
        }
      }
    } finally {
      if (pinMutation.current === request) {
        pinMutation.current = null;
        setPinPending("");
      }
    }
  };

  // Keep the server's recent-chat order within the unpinned group.
  const pinOrder = useMemo(() => new Map(
    [...pinnedChats]
      .sort((a, b) => (Date.parse(b.pinnedAt) || 0) - (Date.parse(a.pinnedAt) || 0))
      .map((chat, index) => [getId(chat.user), index])
  ), [pinnedChats]);
  const archivedIds = useMemo(() => new Set(archivedChats.map(chat => getId(chat.user)).filter(Boolean)), [archivedChats]);
  const sortedRecentChats = useMemo(() => recentChats.filter(item => !archivedIds.has(getId(item._id))).sort((a, b) =>
    (pinOrder.get(getId(a._id)) ?? Number.MAX_SAFE_INTEGER) - (pinOrder.get(getId(b._id)) ?? Number.MAX_SAFE_INTEGER)
  ), [recentChats, archivedIds, pinOrder]);

  // The archive endpoint returns IDs; join them with recent chat details.
  // Keep a fallback row so a chat absent from recent history can still be restored.
  const recentById = useMemo(() => new Map(recentChats.map(item => [getId(item._id), item])), [recentChats]);
  const archiveRows = useMemo(() => [...archivedChats]
    .sort((a, b) => (Date.parse(b.archivedAt) || 0) - (Date.parse(a.archivedAt) || 0))
    .map(chat => {
      const id = getId(chat.user);
      return recentById.get(id) || {
        _id: id,
        name: "Archived chat",
        lastMessage: "Chat details unavailable — unarchive to restore",
        archiveDetailsMissing: true,
      };
    })
    .filter(item => getId(item._id)), [archivedChats, recentById]);
  const filteredArchiveRows = useMemo(() => archiveRows.filter(item =>
    `${item.name || ""} ${item.phone || ""} ${item.lastMessage || ""}`
      .toLowerCase().includes(archiveSearch.trim().toLowerCase())
  ), [archiveRows, archiveSearch]);
  const visibleChatRows = showArchived ? filteredArchiveRows :
    search.trim() ? users : archiveReady ? sortedRecentChats : [];

  // Fetch only the authenticated account's private starred list.
  useEffect(() => {
    if (!showStarred) return;
    const controller = new AbortController();
    const generation = privacyGeneration.current;
    const t = setTimeout(() => {
      setStarLoading(true);
      setStarError("");
    }, 0);
    (async () => {
      try {
        const response = await fetch(`${API_URL}/api/messages/starred`, {
          headers: { Authorization: `Bearer ${token()}` },
          signal: controller.signal,
          cache: "no-store",
        });
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.data)) throw new Error(data.message || "Could not load starred messages");
        if (!controller.signal.aborted && generation === privacyGeneration.current) setStarredMessages(data.data);
      } catch (error) {
        if (!controller.signal.aborted) setStarError(error.message);
      } finally {
        if (!controller.signal.aborted) setStarLoading(false);
      }
    })();
    return () => { clearTimeout(t); controller.abort(); };
  }, [showStarred, starRevision, currentUserId]);

  useEffect(() => {
    if (!showStarred) return;
    const onKey = event => { if (event.key === "Escape") setShowStarred(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [showStarred]);

  const applyStarUpdate = (data, fromSocket = false) => {
    const id = getId(data?.messageId);
    if (!id || typeof data.isStarred !== "boolean") return;
    const pending = starRequests.current.get(id);
    if (fromSocket && pending) pending.socketUpdate = true;
    starHistory.current?.set(id, data.isStarred);
    setMessages(previous => previous.map(message => getId(message._id) === id && !message.isDeletedForEveryone
      ? { ...message, isStarred: data.isStarred } : message));
    if (!data.isStarred) setStarredMessages(previous => previous.filter(message => getId(message._id) !== id));
    setStarRevision(previous => previous + 1);
  };

  const toggleStar = async (message) => {
    const id = getId(message?._id);
    if (!id || message.isDeletedForEveryone || starRequests.current.has(id)) return;
    const request = { socketUpdate: false };
    starRequests.current.set(id, request);
    setPendingStars(previous => [...previous, id]);
    setStarError("");
    setChatError("");
    try {
      const response = await fetch(`${API_URL}/api/messages/star/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token()}` },
      });
      const data = await response.json();
      if (!response.ok || typeof data.data?.isStarred !== "boolean") throw new Error(data.message || "Could not update star");
      if (!request.socketUpdate) applyStarUpdate(data.data);
    } catch (error) {
      setStarError(error.message);
      setChatError(error.message);
    } finally {
      starRequests.current.delete(id);
      setPendingStars(previous => previous.filter(item => item !== id));
    }
  };

  const openStarred = () => {
    setStarSearch("");
    setStarredMessages([]);
    setStarError("");
    setStarLoading(true);
    setShowStarred(true);
  };

  const openOriginalMessage = (message) => {
    const partner = getId(message.sender) === currentUserId ? message.receiver : message.sender;
    const partnerId = getId(partner);
    if (!partnerId) { setStarError("Original conversation unavailable"); return; }
    if (getId(selectedUser?._id) !== partnerId) {
      if (recordingStatus !== "idle" || mediaFile || editing || sending || editSaving || replyTo || newMessage.trim()) {
        setStarError("Finish or cancel your current draft before switching chats."); return;
      }
      const known = [...recentChats, ...users].find(item => getId(item._id) === partnerId);
      handleSelectUser(known || { ...(typeof partner === "object" ? partner : {}), _id: partnerId,
        name: partner.name || "Chat", isOnline: onlineUsersRef.current.has(partnerId) });
    }
    setJumpError("");
    setJumpTarget({ id: getId(message._id), partnerId });
    setShowStarred(false);
  };

  useEffect(() => {
    if (!jumpTarget || getId(selectedUser?._id) !== jumpTarget.partnerId || messagesLoading) return;
    // Wait one frame so the newly selected conversation can render.
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(`chat-message-${jumpTarget.id}`);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        setHighlightId(jumpTarget.id);
      } else {
        setJumpError("Original message is not in the loaded chat history. Open it again from the search results or Starred Messages.");
      }
      setJumpTarget(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [jumpTarget, messagesLoading, messages, selectedUser?._id]);

  useEffect(() => {
    if (!highlightId) return;
    const timer = setTimeout(() => setHighlightId(""), 2500);
    return () => clearTimeout(timer);
  }, [highlightId]);

  // Coalesce bursts of socket events; at most one recent-chat request in flight.
  const fetchRecentChats = () => {
    const work = recentWork.current;
    if (!work.enabled) return;
    work.queued = true;
    if (work.timer !== null || work.controller) return;
    work.timer = setTimeout(async () => {
      work.timer = null;
      work.queued = false;
      const authToken = token();
      if (!authToken || work !== recentWork.current) return;
      const controller = new AbortController();
      work.controller = controller;
      const request = ++recentRequest.current;
      const valid = () => work === recentWork.current && !controller.signal.aborted &&
        request === recentRequest.current && token() === authToken;
      try {
        const response = await fetch(`${API_URL}/api/messages/recent`, {
          headers: { Authorization: `Bearer ${authToken}` }, signal: controller.signal,
          cache: "no-store",
        });
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.chats)) throw new Error(data.message || "Could not load recent chats");
        if (!valid()) return;
        setRecentChats(data.chats.map(item => ({ ...item,
          isOnline: socketRef.current?.connected ? onlineUsersRef.current.has(getId(item._id)) : Boolean(item.isOnline),
        })));
        setRecentError("");
      } catch (err) {
        if (valid()) setRecentError(err.message);
      } finally {
        if (valid()) setRecentLoading(false);
        work.controller = null;
        if (work === recentWork.current && work.queued) fetchRecentChats();
      }
    }, 120);
  };

  useEffect(() => {
    const reqRef = recentRequest;
    const work = recentWork.current;
    work.enabled = true;
    const t = currentUserId ? setTimeout(() => {
      setRecentLoading(true);
      setRecentChats([]);
      actionsRef.current.fetchRecentChats?.();
    }, 0) : null;
    return () => {
      if (t) clearTimeout(t);
      reqRef.current++;
      clearTimeout(work.timer);
      work.controller?.abort();
      recentWork.current = { timer: null, controller: null, queued: false, enabled: false };
    };
  }, [currentUserId]);

  // Mark one message as delivered to the receiver
  const markMessageDelivered = async (messageId) => {
    try {
      const response = await fetch(`${API_URL}/api/messages/delivered`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token()}`,
        },
        body: JSON.stringify({ messageId }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Could not update delivered status");
      }
    } catch (error) {
      console.error("Mark delivered error:", error);
    }
  };

  // Mark all messages from the selected user as seen
  const markConversationSeen = async (userId) => {
    try {
      const response = await fetch(`${API_URL}/api/messages/seen/${userId}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token()}`,
        },
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Could not update seen status");
      }
    } catch (error) {
      console.error("Mark seen error:", error);
    } finally {
      fetchRecentChats();
    }
  };

  useEffect(() => {
    const t = setTimeout(() => setPreview(user?.profilePicture || ""), 0);
    return () => clearTimeout(t);
  }, [user?.profilePicture]);

  // Socket.IO connection and online/offline status
  useEffect(() => {
    const authToken = token();

    if (!currentUserId || !authToken) return undefined;

    const socket = io(API_URL, {
      auth: { token: authToken },
      transports: ["websocket", "polling"],
      reconnection: true,
    });

    const typingTimers = incomingTypingTimers.current;
    socketRef.current = socket;
    const socketTimer = setTimeout(() => setCallSocket(socket), 0);

    const clearIncomingTyping = (id) => {
      clearTimeout(incomingTypingTimers.current.get(id));
      incomingTypingTimers.current.delete(id);
      setTypingUsers((previous) => {
        if (!previous[id]) return previous;
        const next = { ...previous };
        delete next[id];
        return next;
      });
    };

    socket.on("user_typing", (data) => {
      const id = getId(data?.senderId);
      if (!id || id === currentUserId || blockedRef.current.ids.has(id)) return;
      if (data.isTyping === true) {
        clearTimeout(incomingTypingTimers.current.get(id));
        setTypingUsers((previous) => previous[id] ? previous : ({ ...previous, [id]: true }));
        incomingTypingTimers.current.set(
          id,
          setTimeout(() => clearIncomingTyping(id), 4000),
        );
      } else clearIncomingTyping(id);
    });

    socket.on("disconnect", () => {
      stopTyping();
      incomingTypingTimers.current.forEach((timer) => clearTimeout(timer));
      incomingTypingTimers.current.clear();
      setTypingUsers({});
    });

    // Update online status in users list and selected chat
    const updateUserStatus = (userId, isOnline) => {
      const id = getId(userId);
      if (!id) return;

      if (isOnline) {
        onlineUsersRef.current.add(id);
      } else {
        onlineUsersRef.current.delete(id);
      }

      setUsers((previousUsers) =>
        previousUsers.map((item) =>
          getId(item._id) === id ? { ...item, isOnline } : item,
        ),
      );

      setRecentChats((previous) =>
        previous.map((item) =>
          getId(item._id) === id ? { ...item, isOnline } : item,
        ),
      );

      setSelectedUser((previousUser) =>
        previousUser && getId(previousUser._id) === id
          ? { ...previousUser, isOnline }
          : previousUser,
      );
    };

    socket.on("connect", () => {
      console.log("Man Chat Socket connected:", socket.id);
      actionsRef.current.fetchRecentChats?.();
      actionsRef.current.fetchPinnedChats?.();
      actionsRef.current.fetchArchivedChats?.();
      actionsRef.current.fetchBlockedContacts?.();
      actionsRef.current.refreshPrivacy?.();
      // No sound until fresh settings have been received after reconnecting.
      muteRef.current.ready = false;
      actionsRef.current.fetchMutedChats?.();
    });

    const handleUserBlocked = () => {
      if (token() !== authToken) return;
      blockedRef.current.ready = false;
      setBlockReady(false);
      actionsRef.current.fetchBlockedContacts?.();
      actionsRef.current.refreshPrivacy?.();
    };
    const handlePrivacyChanged = () => { if (token() === authToken) actionsRef.current.refreshPrivacy?.(); };
    socket.on("user_blocked", handleUserBlocked);
    socket.on("contact_privacy_changed", handlePrivacyChanged);

    const handleChatMuted = (data) => {
      if (token() !== authToken || !Array.isArray(data?.mutedChats)) return;
      muteRef.current.ready = false;
      actionsRef.current.fetchMutedChats?.();
    };
    socket.on("chat_muted", handleChatMuted);
    const handleChatPinned = () => actionsRef.current.fetchPinnedChats?.();
    socket.on("chat_pinned", handleChatPinned);
    const handleChatArchived = () => {
      actionsRef.current.fetchArchivedChats?.();
      actionsRef.current.fetchPinnedChats?.();
    };
    socket.on("chat_archived", handleChatArchived);

    // Receive currently online users
    socket.on("online_users", (data) => {
      const onlineIds = Array.isArray(data) ? data : data?.users || [];

      onlineUsersRef.current = new Set(onlineIds.map((id) => getId(id)));

      const online = onlineUsersRef.current;
      const update = item => {
        const isOnline = online.has(getId(item._id));
        return item.isOnline === isOnline ? item : { ...item, isOnline };
      };
      const updateList = previous => {
        const next = previous.map(update);
        return next.every((item, i) => item === previous[i]) ? previous : next;
      };
      setUsers(updateList);
      setRecentChats(updateList);
      setSelectedUser(previous => previous ? update(previous) : previous);
    });

    // Receive live online/offline changes
    socket.on("user_status", (data) => {
      if (!data?.userId) return;

      updateUserStatus(data.userId, Boolean(data.isOnline));
    });

    socket.on("connect_error", (error) => {
      console.error("Socket connection error:", error.message);
    });

    return () => {
      clearTimeout(socketTimer);
      actionsRef.current.stopTyping?.();
      typingTimers.forEach((timer) => clearTimeout(timer));
      typingTimers.clear();
      socket.off("user_typing");
      socket.off("disconnect");
      socket.off("online_users");
      socket.off("user_status");
      socket.off("chat_pinned", handleChatPinned);
      socket.off("chat_archived", handleChatArchived);
      socket.off("chat_muted", handleChatMuted);
      socket.off("user_blocked", handleUserBlocked);
      socket.off("contact_privacy_changed", handlePrivacyChanged);
      socket.off("connect");
      socket.off("connect_error");
      socket.disconnect();

      if (socketRef.current === socket) {
        socketRef.current = null;
        setCallSocket(previous => previous === socket ? null : previous);
      }
    };
  }, [currentUserId]);

  // Search registered users
  useEffect(() => {
    const searchValue = search.trim();
    const generation = privacyGeneration.current;

    if (!searchValue) {
      const t = setTimeout(() => {
        setUsers([]);
        setError("");
        setLoading(false);
      }, 0);
      return () => clearTimeout(t);
    }

    let cancelled = false;
    const controller = new AbortController();

    const timer = setTimeout(async () => {
      try {
        setLoading(true);
        setError("");

        const response = await fetch(
          `${API_URL}/api/users/search?search=${encodeURIComponent(searchValue)}`,
          {
            signal: controller.signal,
            headers: {
              Authorization: `Bearer ${token()}`,
            },
          },
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Search failed");
        }

        if (!cancelled && generation === privacyGeneration.current) {
          setUsers(
            (data.users || []).map((item) => ({
              ...item,
              isOnline: onlineUsersRef.current.has(getId(item._id)),
            })),
          );
        }
      } catch (err) {
        if (!cancelled) {
          setUsers([]);
          setError(err.message || "Unable to search users");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }, 400);

    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [search, privacyRevision, currentUserId]);

  // Search recipients independently of the main chat search.
  useEffect(() => {
    const query = forwardSearch.trim();
    const generation = privacyGeneration.current;
    if (!forwardSourceId || !query) {
      const t = setTimeout(() => {
        setForwardUsers([]);
        setForwardSearchError("");
        setForwardLoading(false);
      }, 0);
      return () => clearTimeout(t);
    }
    const controller = new AbortController();
    const startTimer = setTimeout(() => {
      setForwardUsers([]);
      setForwardSearchError("");
      setForwardLoading(true);
    }, 0);
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `${API_URL}/api/users/search?search=${encodeURIComponent(query)}`,
          {
            headers: { Authorization: `Bearer ${token()}` },
            signal: controller.signal,
          },
        );
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Search failed");
        if (!controller.signal.aborted && generation === privacyGeneration.current) setForwardUsers(data.users || []);
      } catch (err) {
        if (!controller.signal.aborted) setForwardSearchError(err.message);
      } finally {
        if (!controller.signal.aborted) setForwardLoading(false);
      }
    }, 400);
    return () => {
      clearTimeout(startTimer);
      clearTimeout(timer);
      controller.abort();
    };
  }, [forwardSourceId, forwardSearch, privacyRevision, currentUserId]);

  // Release temporary image preview URL
  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  // Load conversation whenever selected user changes
  useEffect(() => {
    if (!selectedUser?._id) {
      const t = setTimeout(() => {
        setMessages([]);
        setChatError("");
      }, 0);
      return () => clearTimeout(t);
    }

    let cancelled = false;
    const controller = new AbortController();
    const historyUpdates = new Map();
    reactionHistory.current = historyUpdates;
    const pendingEdits = new Map();
    editHistory.current = pendingEdits;
    const pendingStarUpdates = new Map();
    starHistory.current = pendingStarUpdates;

    const fetchMessages = async () => {
      try {
        setMessagesLoading(true);
        setChatError("");

        const response = await fetch(
          `${API_URL}/api/messages/${selectedUser._id}`,
          {
            signal: controller.signal,
            headers: {
              Authorization: `Bearer ${token()}`,
            },
          },
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Could not load messages");
        }

        if (!cancelled) {
          let history = (data.messages || []).map(message => {
            const updated = historyUpdates.get(getId(message._id));
            return updated && !message.isDeletedForEveryone
              ? { ...message, reactions: updated }
              : message;
          });
          for (const update of pendingEdits.values()) history = mergeEditIntoMessages(history, update);
          history = history.map(message => pendingStarUpdates.has(getId(message._id)) && !message.isDeletedForEveryone
            ? { ...message, isStarred: pendingStarUpdates.get(getId(message._id)) } : message);
          setMessages(history);

          // Opening the conversation marks received messages as seen.
          void actionsRef.current.markConversationSeen?.(selectedUser._id);
        }
      } catch (err) {
        if (!cancelled) {
          setChatError(err.message || "Could not load messages");
        }
      } finally {
        if (reactionHistory.current === historyUpdates) reactionHistory.current = null;
        if (editHistory.current === pendingEdits) editHistory.current = null;
        if (starHistory.current === pendingStarUpdates) starHistory.current = null;
        if (!cancelled) {
          setMessagesLoading(false);
        }
      }
    };

    fetchMessages();

    return () => {
      cancelled = true;
      controller.abort();
      if (reactionHistory.current === historyUpdates) reactionHistory.current = null;
      if (editHistory.current === pendingEdits) editHistory.current = null;
        if (starHistory.current === pendingStarUpdates) starHistory.current = null;
    };
  }, [selectedUser?._id]);

  const applyReactionUpdate = (data, fromSocket = false) => {
    const messageId = getId(data?.messageId);
    if (!messageId || !Array.isArray(data?.reactions)) return;
    const pendingRequest = reactionRequests.current.get(messageId);
    if (fromSocket && pendingRequest) pendingRequest.receivedSocketUpdate = true;
    reactionHistory.current?.set(messageId, data.reactions);
    setMessages(previous => previous.map(message =>
      getId(message._id) === messageId && !message.isDeletedForEveryone
        ? { ...message, reactions: data.reactions }
        : message
    ));
  };

  const handleReaction = async (messageId, emoji) => {
    const id = getId(messageId);
    const receiverId = getId(selectedUser?._id);
    if (!id || !receiverId || !REACTION_EMOJIS.includes(emoji) || reactionRequests.current.has(id)) return;
    const request = { receivedSocketUpdate: false };
    reactionRequests.current.set(id, request);
    setPendingReactionIds(previous => [...previous, id]);
    setOpenReactionId("");
    setChatError("");
    try {
      const response = await fetch(`${API_URL}/api/messages/reaction/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ emoji }),
      });
      const data = await response.json();
      if (!response.ok || !data.success || getId(data.data?.messageId) !== id || !Array.isArray(data.data?.reactions)) {
        throw new Error(data.message || "Failed to update reaction");
      }
      // Do not overwrite a newer Socket.IO update with an older HTTP response.
      if (!request.receivedSocketUpdate) applyReactionUpdate(data.data);
    } catch (err) {
      if (activeChatIdRef.current === receiverId) setChatError(err.message || "Failed to update reaction");
    } finally {
      reactionRequests.current.delete(id);
      setPendingReactionIds(previous => previous.filter(value => value !== id));
    }
  };

  const cancelEdit = () => {
    if (editRequestRef.current) return;
    setEditing(null);
    setEditText("");
    setEditError("");
  };

  const startEdit = (message) => {
    if (!maySendTo(getId(selectedUser?._id)) || editRequestRef.current || sending || mediaFile || replyTo || recordingRef.current ||
        !canEditMessage(message, currentUserId)) return;
    stopTyping();
    setOpenReactionId("");
    setEditError("");
    setEditing(message);
    setEditText(message.text || "");
    setEditClock(Date.now());
  };

  const applyEditUpdate = (data) => {
    const messageId = getId(data?.messageId || data?._id);
    if (!messageId || typeof data.text !== "string" || !data.isEdited || !Number.isFinite(Date.parse(data.editedAt))) return;
    const update = { messageId, text: data.text, editedAt: data.editedAt };
    const pending = editHistory.current?.get(messageId);
    if (!pending || Date.parse(pending.editedAt) <= Date.parse(update.editedAt)) editHistory.current?.set(messageId, update);
    setMessages(previous => mergeEditIntoMessages(previous, update));
    setChatSearchRevision(n => n + 1);
    setStarRevision(previous => previous + 1);
    setReplyTo(previous => getId(previous) === messageId ? mergeMessageEdit(previous, update) : previous);
    setMessageToForward(previous => getId(previous) === messageId ? mergeMessageEdit(previous, update) : previous);
    fetchRecentChats();
  };

  const saveEdit = async (event) => {
    event.preventDefault();
    const messageId = getId(editing?._id);
    const receiverId = getId(selectedUser?._id);
    const text = editText.trim();
    if (!messageId || !receiverId || editRequestRef.current || !text || text.length > 5000) return;
    const latest = messages.find(message => getId(message._id) === messageId);
    if (!canEditMessage(latest, currentUserId)) {
      setEditError("This message can no longer be edited. The 15-minute limit may have expired.");
      return;
    }
    if (text === latest.text) { cancelEdit(); return; }
    const request = {};
    editRequestRef.current = request;
    setEditSaving(true);
    setEditError("");
    try {
      const response = await fetch(`${API_URL}/api/messages/edit/${encodeURIComponent(messageId)}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = await response.json();
      if (!response.ok || !data.success || getId(data.data?._id) !== messageId) {
        throw new Error(data.message || "Failed to edit message");
      }
      if (data.data.isEdited) applyEditUpdate(data.data);
      if (editRequestRef.current === request && activeChatIdRef.current === receiverId) {
        setEditing(null);
        setEditText("");
      }
    } catch (error) {
      if (editRequestRef.current === request && activeChatIdRef.current === receiverId) setEditError(error.message || "Failed to edit message");
    } finally {
      if (editRequestRef.current === request) {
        editRequestRef.current = null;
        setEditSaving(false);
      }
    }
  };

  const handleMessageDeleted = (data) => {
    const messageId = getId(data?.messageId);
    if (!messageId || !["me", "everyone"].includes(data.deleteType)) return;
    setChatSearchRevision(n => n + 1);
    setStarredMessages(previous => previous.filter(item => getId(item._id) !== messageId));
    setStarRevision(previous => previous + 1);

    setMessages(previous => previous
      .filter(item => data.deleteType !== "me" || getId(item._id) !== messageId)
      .map(item => {
        if (getId(item._id) === messageId) {
          return { ...item, text: "This message was deleted",
            isDeletedForEveryone: true, replyTo: null };
        }
        if (getId(item.replyTo) === messageId) {
          return { ...item, replyTo: data.deleteType === "me" ? null :
            { ...item.replyTo, text: "This message was deleted",
              isDeletedForEveryone: true } };
        }
        return item;
      }));
    setReplyTo(previous => getId(previous) === messageId ? null : previous);
    setEditing(previous => getId(previous) === messageId ? null : previous);
    setMessageToForward(previous => getId(previous) === messageId ? null : previous);
    fetchRecentChats();
  };

  const handleDeleteMessage = async (messageId, deleteType) => {
    if (!messageId) return;

    if (!["me", "everyone"].includes(deleteType)) return;

    const confirmed = window.confirm(
      deleteType === "everyone"
        ? "Delete this message for everyone?"
        : "Delete this message for you?",
    );

    if (!confirmed) return;

    try {
      setChatError("");

      const endpoint =
        deleteType === "everyone" ? "delete-for-everyone" : "delete-for-me";

      const response = await fetch(
        `${API_URL}/api/messages/${endpoint}/${messageId}`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${token()}`,
          },
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to delete message");
      }

      handleMessageDeleted({
        messageId,
        deleteType,
      });
    } catch (error) {
      setChatError(error.message);
    }
  };

  // Receive messages instantly using Socket.IO
  useEffect(() => {
    const socket = callSocket;
    const selectedUserId = getId(selectedUser?._id);

    if (!socket) return undefined;

    const handleNewMessage = async (incomingMessage) => {
      const senderId = getId(incomingMessage?.sender);
      const receiverId = getId(incomingMessage?.receiver);

      const belongsToOpenChat =
        (senderId === currentUserId && receiverId === selectedUserId) ||
        (senderId === selectedUserId && receiverId === currentUserId);

      if (!incomingMessage?._id) return;
      if (receiverId === currentUserId && senderId && senderId !== currentUserId) {
        actionsRef.current.notifyIncomingMessage?.(getId(incomingMessage._id), senderId);
      }
      if (!belongsToOpenChat) {
        if (receiverId === currentUserId) {
          actionsRef.current.fetchRecentChats?.();
          await actionsRef.current.markMessageDelivered?.(incomingMessage._id);
        }
        return;
      }

      setMessages((previousMessages) => {
        const exists = previousMessages.some(
          (message) => getId(message._id) === getId(incomingMessage._id),
        );

        return exists
          ? previousMessages
          : [...previousMessages, incomingMessage];
      });

      // The current user received this message in the open chat.
      if (senderId === selectedUserId && receiverId === currentUserId) {
        await actionsRef.current.markMessageDelivered?.(incomingMessage._id);
        await actionsRef.current.markConversationSeen?.(selectedUserId);
      }
    };

    // Update the sender's tick when the receiver gets/reads a message.
    const handleStatusUpdate = (update) => {
      if (!update?.messageId || !update?.status) return;

      setMessages((previousMessages) =>
        previousMessages.map((message) =>
          getId(message._id) === getId(update.messageId)
            ? {
                ...message,
                status: update.status,
                isRead: update.status === "seen",
              }
            : message,
        ),
      );
    };

    socket.on("new_message", handleNewMessage);
    socket.on("status_update", handleStatusUpdate);
    const handleMessageReaction = (data) => actionsRef.current.applyReactionUpdate?.(data, true);
    const onMessageDeleted = (data) => actionsRef.current.handleMessageDeleted?.(data);
    const onMessageEdited = (data) => actionsRef.current.applyEditUpdate?.(data);
    socket.on("message_deleted", onMessageDeleted);
    socket.on("message_reaction", handleMessageReaction);
    socket.on("message_edited", onMessageEdited);
    const handleMessageStarred = data => actionsRef.current.applyStarUpdate?.(data, true);
    const refreshStarred = () => setStarRevision(previous => previous + 1);
    socket.on("message_starred", handleMessageStarred);
    socket.on("connect", refreshStarred);

    return () => {
      socket.off("new_message", handleNewMessage);
      socket.off("status_update", handleStatusUpdate);
      socket.off("message_deleted", onMessageDeleted);
      socket.off("message_reaction", handleMessageReaction);
      socket.off("message_edited", onMessageEdited);
      socket.off("message_starred", handleMessageStarred);
      socket.off("connect", refreshStarred);
    };
  }, [currentUserId, selectedUser?._id, callSocket]);

  // Scroll for a new message, not for reaction or tick updates.
  const lastMessageId = getId(messages[messages.length - 1]?._id);
  useEffect(() => {
    if (jumpTarget || !keepChatAtBottom.current) return;
    messagesEndRef.current?.scrollIntoView({ block: "end", behavior: "instant" });
  }, [lastMessageId, selectedUser?._id, jumpTarget]);

  const handleSelectUser = (selected) => {
    setShowChatSearch(false);
    setChatSearchWord("");
    cancelRecording();
    voiceFileRef.current = null;
    setIsVoiceAttachment(false);
    stopTyping();
    setReplyTo(null);
    setMediaFile(null);
    keepChatAtBottom.current = true;
    activeChatIdRef.current = getId(selected?._id);
    setSelectedUser(blockedRef.current.ids.has(getId(selected?._id)) ? hideContactDetails(selected) : selected);
    setChatError("");
    setJumpError("");
    setJumpTarget(null);
    setMessages([]);
    setShowSelectedProfile(false);
  };

  // Open the forward dialog without changing the active chat.
  const openForwardDialog = (message) => {
    if (!message?._id || message.isDeletedForEveryone || forwardingRef.current) return;
    setForwardSearch("");
    setForwardUsers([]);
    setForwardReceiver(null);
    setForwardError("");
    setForwardSearchError("");
    setMessageToForward(message);
  };

  const closeForwardDialog = () => {
    if (forwardingRef.current) return;
    setMessageToForward(null);
    setForwardReceiver(null);
    setForwardSearch("");
    setForwardError("");
  };

  const handleForwardMessage = async () => {
    const messageId = getId(messageToForward?._id);
    const receiverId = getId(forwardReceiver?._id);
    if (!messageId || !receiverId || forwardingRef.current) return;
    if (!maySendTo(receiverId)) { setForwardError("You cannot send messages to this contact"); return; }
    if (receiverId === currentUserId) {
      setForwardError("You cannot forward a message to yourself");
      return;
    }

    forwardingRef.current = true;
    setForwarding(true);
    setForwardError("");
    try {
      const response = await fetch(`${API_URL}/api/messages/forward`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token()}`,
        },
        body: JSON.stringify({ messageId, receiverId }),
      });
      const data = await response.json();
      if (!response.ok || !data.data?._id) {
        throw new Error(data.message || "Failed to forward message");
      }
      // Only insert into the open conversation when it is the destination.
      if (activeChatIdRef.current === receiverId) {
        setMessages(previous => previous.some(item => getId(item._id) === getId(data.data._id))
          ? previous : [...previous, data.data]);
      }
      setMessageToForward(null);
      setForwardReceiver(null);
      setForwardSearch("");
      fetchRecentChats();
    } catch (err) {
      setForwardError(err.message || "Failed to forward message");
    } finally {
      forwardingRef.current = false;
      setForwarding(false);
    }
  };

  // Use existing chats first; search can find other registered users.
  const forwardCandidates = Array.from(new Map(
    (forwardSearch.trim() ? forwardUsers : [...recentChats, ...users])
      .filter(item => getId(item._id) && getId(item._id) !== currentUserId && !blockedIds.has(getId(item._id)))
      .map(item => [getId(item._id), item])
  ).values());

  const handleMediaChange = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || sending || recordingRef.current || !maySendTo(getId(selectedUser?._id))) return;
    const allowed = /\.(jpe?g|png|webp|gif|mp4|webm|mp3|wav|pdf|docx|xlsx)$/i;
    if (!allowed.test(file.name) || file.size > 10 * 1024 * 1024 || !file.size) {
      setChatError("Select a supported, non-empty file up to 10 MB");
      return;
    }
    setChatError("");
    setReplyTo(null);
    voiceFileRef.current = null;
    setIsVoiceAttachment(false);
    setMediaFile(file);
  };

  const handleSendMedia = async () => {
    const receiverId = getId(selectedUser?._id);
    if (!maySendTo(receiverId) || !mediaFile || sending || mediaSendingRef.current) return;
    mediaSendingRef.current = true;
    setSending(true);
    setChatError("");
    stopTyping();
    try {
      const form = new FormData();
      form.append("receiverId", receiverId);
      form.append("file", mediaFile);
      const isVoice = voiceFileRef.current === mediaFile;
      form.append("text", isVoice ? "" : newMessage.trim());
      if (isVoice) form.append("isVoiceMessage", "true");
      const response = await fetch(`${API_URL}/api/messages/send-media`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token()}` },
        body: form,
      });
      const data = await response.json();
      if (!response.ok || !data.data?._id) {
        throw new Error(data.message || "Failed to send media");
      }
      if (activeChatIdRef.current === receiverId) {
        setMessages(previous => previous.some(item => getId(item._id) === getId(data.data._id))
          ? previous : [...previous, data.data]);
        voiceFileRef.current = null;
        setIsVoiceAttachment(false);
        setMediaFile(null);
        setNewMessage("");
        setReplyTo(null);
      }
      fetchRecentChats();
    } catch (err) {
      if (activeChatIdRef.current === receiverId) setChatError(err.message || "Failed to send media");
    } finally {
      mediaSendingRef.current = false;
      setSending(false);
    }
  };

  // Send message
  const handleSendMessage = async (event) => {
    event.preventDefault();

    const text = newMessage.trim();

    if (editing || !maySendTo(getId(selectedUser?._id))) return;
    if (sending || mediaSendingRef.current || recordingRef.current) return;
    if (mediaFile) return handleSendMedia();
    if (!text || !selectedUser?._id) return;
    const receiverId = getId(selectedUser._id);
    stopTyping();

    try {
      setSending(true);
      setChatError("");

      const response = await fetch(`${API_URL}/api/messages/send`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token()}`,
        },
        body: JSON.stringify({
          receiverId: selectedUser._id,
          text,
          ...(replyTo ? { replyTo: replyTo._id } : {}),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Message send failed");
      }

      if (!data.data) {
        throw new Error("Message response did not contain message data");
      }

      // Show confirmed message only in its own conversation.
      if (activeChatIdRef.current === receiverId) {
        setMessages(previous => previous.some(message => getId(message._id) === getId(data.data._id))
          ? previous : [...previous, data.data]);
        setNewMessage("");
        setReplyTo(null);
      }
      fetchRecentChats();
    } catch (err) {
      if (activeChatIdRef.current === receiverId) setChatError(err.message || "Message send failed");
    } finally {
      setSending(false);
    }
  };

  // Select profile photo
  const handlePhotoChange = (event) => {
    const file = event.target.files?.[0];

    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setProfileMessage("Please select an image file.");
      event.target.value = "";
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setProfileMessage("Image must be smaller than 5 MB.");
      event.target.value = "";
      return;
    }

    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
    }

    const objectUrl = URL.createObjectURL(file);
    previewUrlRef.current = objectUrl;

    setSelectedPhoto(file);
    setPreview(objectUrl);
    setProfileMessage("");
  };

  // Upload profile photo
  const handleUpload = async () => {
    if (!selectedPhoto) {
      setProfileMessage("Please select a photo first.");
      return;
    }

    try {
      setUploading(true);
      setProfileMessage("");

      const formData = new FormData();
      formData.append("photo", selectedPhoto);

      const response = await fetch(`${API_URL}/api/profile/upload-photo`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token()}`,
        },
        body: formData,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Photo upload failed");
      }

      if (!data.profilePicture) {
        throw new Error("Uploaded image URL was not returned");
      }

      const updatedUser = {
        ...user,
        profilePicture: data.profilePicture,
      };

      localStorage.setItem("user", JSON.stringify(updatedUser));

      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }

      setPreview(data.profilePicture);
      setSelectedPhoto(null);
      setProfileMessage("Profile photo updated successfully.");
    } catch (err) {
      setProfileMessage(err.message || "Photo upload failed");
    } finally {
      setUploading(false);
    }
  };

  // Delete profile photo
  const handleDeletePhoto = async () => {
    if (!window.confirm("શું તમે ખરેખર profile photo delete કરવા માંગો છો?")) {
      return;
    }

    try {
      setUploading(true);
      setProfileMessage("");

      const response = await fetch(`${API_URL}/api/profile/delete-photo`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token()}`,
        },
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Photo delete failed");
      }

      const updatedUser = {
        ...user,
        profilePicture: "",
      };

      localStorage.setItem("user", JSON.stringify(updatedUser));

      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }

      setSelectedPhoto(null);
      setPreview("");
      setProfileMessage(data.message || "Profile photo deleted.");
    } catch (err) {
      setProfileMessage(err.message || "Photo delete failed");
    } finally {
      setUploading(false);
    }
  };

  const formatLastSeen = (date) => {
    if (!date) return "Last seen unavailable";

    return new Date(date).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  };

  const isOwnMessage = (message) => {
    return getId(message.sender) === currentUserId;
  };

  useEffect(() => {
    actionsRef.current = {
      cancelRecording,
      fetchBlockedContacts,
      fetchMutedChats,
      fetchPinnedChats,
      fetchArchivedChats,
      fetchRecentChats,
      refreshPrivacy,
      markConversationSeen,
      markMessageDelivered,
      applyEditUpdate,
      handleMessageDeleted,
      applyReactionUpdate,
      applyStarUpdate,
      stopTyping,
      cancelEdit,
      notifyIncomingMessage,
    };
  });

  return (
    <div className={`dashboard ${selectedUser ? "chat-selected" : ""}`}>
      <GroupVoiceCall key={`group-voice-${currentUserId}`} ref={groupVoiceCallRef} socket={callSocket} userId={currentUserId} apiUrl={API_URL} authToken={token()} />
      <GroupVideoCall key={`group-video-${currentUserId}`} ref={groupVideoCallRef} socket={callSocket} userId={currentUserId} apiUrl={API_URL} authToken={token()} />
      <VoiceCall key={currentUserId} ref={voiceCallRef} socket={callSocket} userId={currentUserId} />
      {showCalls && <CallHistoryBoundary onClose={() => setShowCalls(false)}><CallHistory key={currentUserId} userId={currentUserId} authToken={token()} apiUrl={API_URL}
          socket={callSocket} onClose={() => setShowCalls(false)}
          canCall={person => Boolean(callSocket && blockReady && recordingStatus === "idle" && getId(person) && getId(person) !== currentUserId && !blockedIds.has(getId(person)))}
          onCall={(person, callType) => { setShowCalls(false); voiceCallRef.current?.start(person, callType); }} /></CallHistoryBoundary>}
      <Suspense fallback={<div role="status" style={{position:"fixed",inset:0,zIndex:10000,background:"#fff",color:"#075e54",display:"grid",placeContent:"center"}}>Loading… <button onClick={() => {setShowStatus(false);setShowGroupChat(false);setShowCalls(false);}}>Cancel</button></div>}>
        {showStatus && <StatusPanel user={user} socket={callSocket} onClose={() => setShowStatus(false)} />}
        {showGroupChat && <GroupChat user={user} socket={callSocket} onGroupVoiceCall={group => { if(recordingStatus === "idle") groupVoiceCallRef.current?.open(group); }} onGroupVideoCall={callSocket && recordingStatus === "idle" ? group => groupVideoCallRef.current?.open(group) : undefined} onClose={() => setShowGroupChat(false)} />}
      </Suspense>
      <aside className="sidebar">
        <div className="sidebar-header">
          <div className="mc-header-brand"><h2>Man Chat</h2>{notificationControl}</div>

          <div className="header-actions">
            <button type="button" className="starred-header-button" title="Status updates" aria-label="Status updates" onClick={() => setShowStatus(true)}>◉</button>
            <button type="button" className="starred-header-button" title="Group chats" aria-label="Group chats" onClick={() => setShowGroupChat(true)}>👥</button>
            <button type="button" className="starred-header-button" title="Starred Messages" aria-label="Starred Messages" onClick={openStarred}>★</button>
            <button title="My Profile" onClick={() => setShowProfile(true)}>
              <img
                src={preview || DEFAULT_IMAGE}
                alt="My profile"
                onError={(event) => {
                  event.currentTarget.src = DEFAULT_IMAGE;
                }}
              />
            </button>

            <button className="logout-icon" title="Logout" onClick={() => { cancelRecording(); onLogout(); }}>
              ↪
            </button>
          </div>
        </div>

        <button type="button" className="mc-history-open" aria-label="Call history" onClick={() => setShowCalls(true)}>📞 Calls / Call History</button>

        <div className="mute-sound-settings">
          <button type="button" className="blocked-list-open" onClick={() => { setShowBlockedContacts(true); fetchBlockedContacts(); }}>⛔ Blocked contacts ({blockedContacts.length})</button>
          {blockError && <div role="alert" className="block-error">{blockError} <button type="button" onClick={fetchBlockedContacts}>Retry</button></div>}
          <button type="button" aria-pressed={soundEnabled} onClick={toggleNotificationSound}>
            {soundEnabled ? "🔊 Sound On" : "🔇 Enable message sound"}
          </button>
          {soundError && <small role="alert">{soundError}</small>}
          {muteError && <div className="mute-error" role="alert">{muteError} <button type="button" onClick={fetchMutedChats} disabled={muteLoading}>Retry</button></div>}
          {!muteReady && muteLoading && <small>Loading mute settings…</small>}
        </div>

        <div className="search-container">
          <span aria-hidden="true">🔍</span>

          <input
            type="text"
            placeholder={showArchived ? "Search archived chats..." : "Search name or mobile number..."}
            value={showArchived ? archiveSearch : search}
            onChange={(event) => showArchived ? setArchiveSearch(event.target.value) : setSearch(event.target.value)}
          />

          {(showArchived ? archiveSearch : search) && (
            <button type="button" onClick={() => showArchived ? setArchiveSearch("") : setSearch("")}>
              ✕
            </button>
          )}
        </div>

        <div className="users-list">
          <h3>{showArchived ? "Archived Chats" : search.trim() ? "Registered Users" : "Recent Chats"}</h3>

          {showArchived ? (
            <button type="button" className="archive-section-button" onClick={() => { setShowArchived(false); setArchiveSearch(""); }}>
              <span aria-hidden="true">←</span> Back to chats
            </button>
          ) : !search.trim() && (
            <button type="button" className="archive-section-button" onClick={() => { setSearch(""); setArchiveSearch(""); setShowArchived(true); }}>
              <span aria-hidden="true">▣</span> Archived
              <span className="archive-count">{archiveReady ? archivedIds.size : "…"}</span>
            </button>
          )}
          {(showArchived || !search.trim()) && archiveError && (
            <div className="archive-error" role="alert">
              {archiveError} <button type="button" onClick={() => { fetchArchivedChats(); fetchPinnedChats(); }} disabled={archiveLoading || Boolean(archivePending)}>Retry</button>
            </div>
          )}
          {(showArchived || !search.trim()) && !archiveReady && archiveLoading && (
            <div className="empty-message">Loading archived chat settings...</div>
          )}
          {showArchived && archiveReady && !recentLoading && !filteredArchiveRows.length && (
            <div className="empty-message">{archiveSearch.trim() ? "No matching archived chats." : "No archived chats."}</div>
          )}

          {!showArchived && !search.trim() && (
            <div className="pinned-chats-status">
              <span>{pinsLoading && !pinsReady ? "Loading pins…" : pinsReady ? `${pinnedChats.length}/3 chats pinned` : "Pinned chats unavailable"}</span>
              {pinsError && (
                <div className="pinned-chats-error" role="alert">
                  {pinsError} <button type="button" onClick={fetchPinnedChats} disabled={pinsLoading || Boolean(pinPending)}>Retry</button>
                </div>
              )}
            </div>
          )}

          {(showArchived || !search.trim()) && recentLoading && (
            <div className="empty-message">Loading recent chats...</div>
          )}
          {(showArchived || !search.trim()) && recentError && (
            <div className="error-message">{recentError}</div>
          )}
          {!showArchived && !search.trim() && archiveReady &&
            !recentLoading && !recentError && sortedRecentChats.length === 0 && (
              <div className="empty-message">
                {archivedIds.size ? "No unarchived chats. Open Archived to view them." : "No chats yet. Search for a user to start chatting."}
              </div>
            )}

          {!showArchived && loading && <div className="empty-message">Searching users...</div>}

          {!showArchived && error && <div className="error-message">{error}</div>}

          {!showArchived && !loading && search.trim() && !error && users.length === 0 && (
            <div className="empty-message">No registered users found.</div>
          )}

          {visibleChatRows.map((item) => (
            <div className="pinned-chat-row" key={getId(item._id)}>
            <button
              type="button"
              className={`user-item ${
                selectedUser?._id === item._id ? "active-user" : ""
              }`}
              disabled={Boolean(item.archiveDetailsMissing)}
              onClick={() => handleSelectUser(item)}
            >
              <div className="user-avatar">
                <img
                  src={(!blockedIds.has(getId(item._id)) && item.profilePicture) || DEFAULT_IMAGE}
                  alt={item.name}
                  onError={(event) => {
                    event.currentTarget.src = DEFAULT_IMAGE;
                  }}
                />

                <span
                  className={!blockedIds.has(getId(item._id)) && item.isOnline ? "online-dot" : "offline-dot"}
                />
              </div>

              <div className="user-details">
                <h4>{item.name}{blockedIds.has(getId(item._id)) && <small className="blocked-contact-tag"> · Blocked</small>}</h4>
                <p>
                  {search.trim()
                    ? item.phone
                    : !blockedIds.has(getId(item._id)) && typingUsers[getId(item._id)]
                      ? "Typing..."
                      : `${getId(item.lastMessageSender) === currentUserId ? "You: " : ""}${item.lastMessage || ""}`}
                </p>
                <small>
                  {search.trim()
                    ? !blockedIds.has(getId(item._id)) && item.isOnline
                      ? "Online"
                      : "Offline"
                    : item.lastMessageTime
                      ? new Date(item.lastMessageTime).toLocaleString("en-IN", {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : ""}
                </small>
                {!search.trim() && item.unreadCount > 0 && (
                  <span
                    className="recent-unread"
                    style={{
                      background: "#128c7e",
                      color: "#fff",
                      borderRadius: "12px",
                      padding: "2px 7px",
                      marginLeft: "8px",
                      fontSize: "12px",
                    }}
                  >
                    {item.unreadCount}
                  </span>
                )}
              </div>
            </button>
            {!showArchived && !search.trim() && (
              <button
                type="button"
                className={`chat-pin-button${pinOrder.has(getId(item._id)) ? " is-pinned" : ""}`}
                title={pinOrder.has(getId(item._id)) ? "Unpin chat" : "Pin chat"}
                aria-label={`${pinOrder.has(getId(item._id)) ? "Unpin" : "Pin"} ${item.name || "chat"}`}
                aria-pressed={pinOrder.has(getId(item._id))}
                disabled={!pinsReady || !archiveReady || pinsLoading || archiveLoading || Boolean(pinPending) || Boolean(archivePending)}
                onClick={() => togglePinChat(item)}
              >
                <span aria-hidden="true">{pinPending === getId(item._id) ? "…" : "📌"}</span>
              </button>
            )}
            {(showArchived || !search.trim()) && (
              <button
                type="button"
                className={`chat-archive-button${showArchived ? " is-archived" : ""}`}
                title={showArchived ? "Unarchive chat" : "Archive chat"}
                aria-label={`${showArchived ? "Unarchive" : "Archive"} ${item.name || "chat"}`}
                disabled={!archiveReady || archiveLoading || Boolean(archivePending) || Boolean(pinPending)}
                onClick={() => toggleArchiveChat(item)}
              >
                {archivePending === getId(item._id) ? "…" : (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="3" width="18" height="4" rx="1" />
                    <path d="M5 7v13h14V7" />
                    {showArchived ? <path d="M12 16v-6m-3 3 3-3 3 3" /> : <path d="M12 10v6m-3-3 3 3 3-3" />}
                  </svg>
                )}
              </button>
            )}
            {(showArchived || !search.trim()) && (
              <button type="button"
                className={`chat-mute-button${activeMuteById.has(getId(item._id)) ? " is-muted" : ""}`}
                title={activeMuteById.has(getId(item._id)) ? "Muted — manage notifications" : "Mute notifications"}
                aria-label={`Notification settings for ${item.name || "chat"}`}
                aria-pressed={activeMuteById.has(getId(item._id))}
                disabled={!muteReady || muteLoading || Boolean(mutePending)}
                onClick={() => openMuteSettings(item)}>
                <span aria-hidden="true">{mutePending === getId(item._id) ? "…" : activeMuteById.has(getId(item._id)) ? "🔕" : "🔔"}</span>
              </button>
            )}
            </div>
          ))}
        </div>
      </aside>

      {muteTarget && (
        <div className="mute-overlay" onClick={() => !mutePending && setMuteTarget(null)}>
          <section className="mute-dialog" role="dialog" aria-modal="true" aria-labelledby="mute-dialog-title" onClick={event => event.stopPropagation()}>
            <h3 id="mute-dialog-title">Mute notifications</h3>
            <p>{muteTarget.name}</p>
            {activeMuteById.has(muteTarget._id) && <p className="mute-active-label">🔕 {activeMuteById.get(muteTarget._id).isPermanent ? "Muted always" : `Muted until ${new Date(activeMuteById.get(muteTarget._id).mutedUntil).toLocaleString()}`}</p>}
            <fieldset disabled={Boolean(mutePending)}>
              <legend>Mute duration</legend>
              {[["8h", "8 hours"], ["1w", "1 week"], ["always", "Always"]].map(([value, label]) => (
                <label key={value}><input type="radio" name="mute-duration" value={value} checked={muteDuration === value} onChange={() => setMuteDuration(value)} /> {label}</label>
              ))}
            </fieldset>
            {muteError && <p className="mute-error" role="alert">{muteError}</p>}
            <div className="mute-dialog-actions">
              <button type="button" disabled={Boolean(mutePending)} onClick={() => setMuteTarget(null)}>Cancel</button>
              {activeMuteById.has(muteTarget._id) && <button type="button" disabled={Boolean(mutePending) || !muteReady} onClick={() => saveMuteSettings("unmute")}>Unmute</button>}
              <button className="mute-save" type="button" disabled={Boolean(mutePending) || !muteReady} onClick={() => saveMuteSettings(muteDuration)}>{mutePending ? "Saving…" : "Mute"}</button>
            </div>
          </section>
        </div>
      )}

      <main className="chat-area">
        {selectedUser ? (
          <>
            <header className="chat-header">
              <button
                className="mobile-back"
                type="button"
                onClick={() => {
                  cancelRecording();
                  voiceFileRef.current = null;
                  setIsVoiceAttachment(false);
                  stopTyping();
                  activeChatIdRef.current = "";
                  setMediaFile(null);
                  setReplyTo(null);
                  setShowChatSearch(false);
                  setChatSearchWord("");
                  setSelectedUser(null);
                }}
                aria-label="Back to users"
              >
                ←
              </button>

              <img
                src={(!selectedBlocked && selectedUser.profilePicture) || DEFAULT_IMAGE}
                alt={selectedUser.name}
                title="View profile"
                onClick={() => setShowSelectedProfile(true)}
                onError={(event) => {
                  event.currentTarget.src = DEFAULT_IMAGE;
                }}
              />

              <div>
                <h3>{selectedUser.name}</h3>
                <p
                  style={
                    typingUsers[getId(selectedUser._id)]
                      ? { color: "#16a34a" }
                      : undefined
                  }
                >
                  {selectedBlocked ? "Blocked contact" : typingUsers[getId(selectedUser._id)]
                    ? "typing..."
                    : selectedUser.isOnline
                      ? "Online"
                      : "Offline"}
                </p>
              </div>
              <button type="button" className="mc-call-start" aria-label="Start voice call" title="Voice call"
                disabled={!callSocket || !blockReady || selectedBlocked || recordingStatus !== "idle"}
                onClick={() => voiceCallRef.current?.start(selectedUser)}>📞 Call</button>
              <button type="button" className="mc-call-start mc-video-start" aria-label="Start video call" title="Video call"
                disabled={!callSocket || !blockReady || selectedBlocked || recordingStatus !== "idle"}
                onClick={() => voiceCallRef.current?.start(selectedUser, "video")}>📹 Video</button>

            </header>
            <ActualEncryptedChat
              key={`${currentUserId}:${selectedUser._id}`}
              peerId={selectedUser._id}
              allowed={blockReady && !selectedBlocked}
            />
            <details key={`legacy:${currentUserId}:${selectedUser._id}`} className="legacy-chat-archive">
              <summary>Legacy message archive (not E2EE)</summary>
              <p>Read-only history. New messages must use encrypted chat above.</p>
              {messagesLoading && <p>Loading legacy messages…</p>}
              {chatError && <p role="alert">{chatError}</p>}
              <section className="messages-container" style={{maxHeight: 260, overflow: "auto"}}>
                {messages.map(item => <div key={item._id} className="message-row">
                  <div className="message-bubble">
                    <strong>{isOwnMessage(item) ? "You" : selectedUser.name}</strong>
                    <p>{item.isDeletedForEveryone ? "This message was deleted" : item.text}</p>
                    {!item.isDeletedForEveryone && item.attachment && <MediaMessage item={item} authToken={token()} searchWord="" />}
                    <small>{item.createdAt ? new Date(item.createdAt).toLocaleString() : ""}</small>
                  </div>
                </div>)}
                <div ref={messagesEndRef}/>
              </section>
            </details>
            {selectedBlocked && <button type="button" disabled={!blockReady || Boolean(blockPending)} onClick={() => changeBlock(selectedUser, "unblock")}>Unblock contact</button>}
            {!blockReady && <button type="button" onClick={fetchBlockedContacts}>Retry contact settings</button>}

          </>
        ) : (
          <div className="welcome-screen">
            <div className="welcome-icon">💬</div>

            <h1>Welcome to Man Chat</h1>

            <p>
              Search registered users and select someone to start a
              conversation.
            </p>

            <span>Your personal messaging space.</span>
          </div>
        )}
      </main>

      {showSelectedProfile && selectedUser && (
        <div
          className="profile-overlay"
          onClick={() => setShowSelectedProfile(false)}
        >
          <div
            className="profile-modal user-profile-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="close-profile"
              onClick={() => setShowSelectedProfile(false)}
            >
              ✕
            </button>

            <h2>User Profile</h2>

            <div className="profile-photo-wrapper">
              <img
                src={(!selectedBlocked && selectedUser.profilePicture) || DEFAULT_IMAGE}
                alt={selectedUser.name}
                onError={(event) => {
                  event.currentTarget.src = DEFAULT_IMAGE;
                }}
              />
            </div>

            <h3>{selectedUser.name}</h3>
            <p>{selectedUser.phone}</p>

            <div className="user-profile-info">
              <button type="button" className={selectedBlocked ? "unblock-contact-button" : "block-contact-button"}
                disabled={!blockReady || Boolean(blockPending)} onClick={() => changeBlock(selectedUser, selectedBlocked ? "unblock" : "block")}>
                {blockPending === getId(selectedUser._id) ? "Updating…" : selectedBlocked ? "Unblock contact" : "⛔ Block contact"}
              </button>
              {blockError && <p role="alert" className="block-error">{blockError}</p>}
              {selectedBlocked ? <p>Profile information hidden.</p> : <>
              <div>
                <strong>About</strong>
                <p>{selectedUser.about || "About unavailable"}</p>
              </div>

              <div>
                <strong>Status</strong>
                <p>{selectedUser.isOnline ? "🟢 Online" : "⚪ Offline"}</p>
              </div>

              {!selectedUser.isOnline && (
                <div>
                  <strong>Last Seen</strong>
                  <p>{formatLastSeen(selectedUser.lastSeen)}</p>
                </div>
              )}
              </>}
            </div>
          </div>
        </div>
      )}

      {showBlockedContacts && (
        <div className="profile-overlay" onClick={() => setShowBlockedContacts(false)}>
          <section className="profile-modal blocked-contacts-modal" role="dialog" aria-modal="true" aria-label="Blocked contacts" onClick={event => event.stopPropagation()}>
            <button type="button" className="close-profile" aria-label="Close blocked contacts" onClick={() => setShowBlockedContacts(false)}>✕</button>
            <h2>Blocked contacts</h2>
            {blockError && <p role="alert" className="block-error">{blockError}</p>}
            {!blockReady && <button type="button" onClick={fetchBlockedContacts}>Retry loading contacts</button>}
            {blockReady && !blockedContacts.length && <p>No blocked contacts.</p>}
            {blockedContacts.map(contact => (
              <div className="blocked-contact-row" key={getId(contact.user)}>
                <div><strong>{contact.user?.name || "Contact"}</strong><small>{contact.user?.phone || ""}</small></div>
                <button type="button" className="unblock-contact-button" disabled={!blockReady || Boolean(blockPending)} onClick={() => changeBlock({ _id: getId(contact.user), name: contact.user?.name }, "unblock")}>Unblock</button>
              </div>
            ))}
          </section>
        </div>
      )}

      {showStarred && (
        <div className="profile-overlay" onClick={() => setShowStarred(false)}>
          <section className="starred-messages-panel" role="dialog" aria-modal="true" aria-label="Starred Messages" onClick={event => event.stopPropagation()}>
            <header className="starred-panel-header">
              <h2>★ Starred Messages</h2>
              <button type="button" aria-label="Close starred messages" onClick={() => setShowStarred(false)}>✕</button>
            </header>
            <input className="starred-search-input" type="search" autoFocus placeholder="Search saved messages..." value={starSearch} onChange={event => setStarSearch(event.target.value)} />
            {starError && <div role="alert" className="starred-error">{starError} <button type="button" onClick={() => setStarRevision(previous => previous + 1)}>Retry</button></div>}
            {starLoading && <p role="status">Loading starred messages...</p>}
            <div className="starred-list">
              {!starLoading && !starError && !starredMessages.length && <p>No starred messages yet.</p>}
              {starredMessages.filter(message => [message.text, message.attachment?.fileName, message.sender?.name, message.receiver?.name].some(value => String(value || "").toLowerCase().includes(starSearch.trim().toLowerCase()))).map(message => {
                const own = getId(message.sender) === currentUserId;
                const partner = own ? message.receiver : message.sender;
                return (
                  <article className="starred-list-item" key={getId(message._id)}>
                    <div className="starred-item-meta"><strong>{own ? "You → " : ""}{partner?.name || "Chat"}</strong><small>{message.createdAt ? new Date(message.createdAt).toLocaleString("en-IN") : ""}</small></div>
                    {message.attachment && <MediaMessage item={message} authToken={token()} />}
                    <p>{message.text}</p>
                    <div className="starred-item-actions">
                      <button type="button" onClick={() => openOriginalMessage(message)}>Open chat ↗</button>
                      <button type="button" disabled={pendingStars.includes(getId(message._id))} onClick={() => toggleStar(message)}>★ Unstar</button>
                    </div>
                  </article>
                );
              })}
              {!starLoading && starredMessages.length > 0 && !starredMessages.some(message => [message.text, message.attachment?.fileName, message.sender?.name, message.receiver?.name].some(value => String(value || "").toLowerCase().includes(starSearch.trim().toLowerCase()))) && <p>No matching messages.</p>}
            </div>
          </section>
        </div>
      )}

      {showProfile && (
        <div className="profile-overlay" onClick={() => setShowProfile(false)}>
          <div
            className="profile-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="close-profile"
              onClick={() => {
                setShowProfile(false);
                setProfileMessage("");
              }}
            >
              ✕
            </button>

            <h2>My Profile</h2>

            <div className="profile-photo-wrapper">
              <img
                src={preview || DEFAULT_IMAGE}
                alt="My profile"
                onError={(event) => {
                  event.currentTarget.src = DEFAULT_IMAGE;
                }}
              />
            </div>

            <h3>{user?.name || "Man Chat User"}</h3>
            <p>{user?.phone}</p>

            <div className="upload-section">
              <label htmlFor="profilePhoto">Choose Profile Photo</label>

              <input
                id="profilePhoto"
                type="file"
                accept="image/*"
                onChange={handlePhotoChange}
              />

              <button
                onClick={handleUpload}
                disabled={!selectedPhoto || uploading}
              >
                {uploading ? "Please wait..." : "Upload Photo"}
              </button>

              <button
                className="delete-photo-button"
                onClick={handleDeletePhoto}
                disabled={uploading || (!preview && !user?.profilePicture)}
              >
                Delete Profile Photo
              </button>
            </div>

            {profileMessage && (
              <p className="profile-message">{profileMessage}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default Profile;
