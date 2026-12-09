import { useCallback, useEffect, useRef, useState } from "react";

import { matrixManager } from "../matrix/cryptoClient.js";
import useMobileChatViewport from "../hooks/useMobileChatViewport.js";
import "./ActualEncryptedChat.css";
import "./ActualEncryptedGroup.css";
import "../styles/mobileChat.css";

import {
  validateRoster,
  options,
  clientCheck,
  guardGroup,
  groupRows,
  sendGroupText,
  sendGroupFile,
  downloadGroupFile,
} from "../matrix/actualGroup.mjs";

import {
  startHistoryRefresh,
  recentRows,
  guardedPage,
} from "../matrix/historyScheduler.mjs";

import { bindRoom } from "../matrix/roomMapping.mjs";

import EncryptedMediaPanel from "./EncryptedMediaPanel.jsx";
import EncryptedFeaturesPanel from "./EncryptedFeaturesPanel.jsx";
import useAutomaticMatrix from "../hooks/useAutomaticMatrix.js";

import "./ActualEncryptedChat.css";
import "./ActualEncryptedGroup.css";

const api = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(
  /\/$/,
  "",
);

const EMOJIS = [
  "😀",
  "😂",
  "😊",
  "😍",
  "🥰",
  "😎",
  "😢",
  "😭",
  "😡",
  "🤔",
  "😴",
  "😅",
  "👍",
  "👎",
  "👏",
  "🙏",
  "🙌",
  "🤝",
  "❤️",
  "💙",
  "💚",
  "🔥",
  "🎉",
  "💯",
  "👋",
  "✅",
  "✨",
  "🚀",
  "💻",
  "🎂",
];

const SENDER_COLORS = [
  "#0891b2",
  "#db2777",
  "#7c3aed",
  "#059669",
  "#d97706",
  "#2563eb",
];

function GroupIcon({ name, size = 22 }) {
  const paths = {
    smile: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M8 14a4 4 0 0 0 8 0" />
        <path d="M9 9h.01M15 9h.01" />
      </>
    ),

    send: (
      <>
        <path d="m22 2-7 20-4-9-9-4Z" />
        <path d="M22 2 11 13" />
      </>
    ),

    clip: (
      <path d="m21 11-8.5 8.5a5 5 0 0 1-7-7L15 3a3.5 3.5 0 0 1 5 5l-9.5 9.5a2 2 0 0 1-3-3L16 6" />
    ),

    mic: (
      <>
        <rect x="9" y="2" width="6" height="12" rx="3" />
        <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8" />
      </>
    ),

    lock: (
      <>
        <rect x="5" y="10" width="14" height="11" rx="2" />
        <path d="M8 10V6a4 4 0 0 1 8 0v4" />
      </>
    ),

    search: (
      <>
        <circle cx="10" cy="10" r="6" />
        <path d="m15 15 5 5" />
      </>
    ),

    settings: (
      <>
        <circle cx="5" cy="12" r="1" />
        <circle cx="12" cy="12" r="1" />
        <circle cx="19" cy="12" r="1" />
      </>
    ),

    close: <path d="m6 6 12 12M18 6 6 18" />,

    down: <path d="M12 4v16M5 13l7 7 7-7" />,

    users: (
      <>
        <circle cx="9" cy="7" r="4" />
        <path d="M2 21v-3a7 7 0 0 1 14 0v3" />
        <path d="M17 3a4 4 0 0 1 0 8M22 21v-3a7 7 0 0 0-4-6" />
      </>
    ),

    file: (
      <>
        <path d="M14 2H5v20h14V7Z" />
        <path d="M14 2v6h5M8 13h8M8 17h6" />
      </>
    ),

    download: (
      <>
        <path d="M12 3v12M7 10l5 5 5-5" />
        <path d="M4 16v5h16v-5" />
      </>
    ),

    shield: (
      <>
        <path d="M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6Z" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

function senderColor(sender) {
  const value = String(sender || "");

  let hash = 0;

  for (let i = 0; i < value.length; i++) {
    hash = (hash + value.charCodeAt(i)) >>> 0;
  }

  return SENDER_COLORS[hash % SENDER_COLORS.length];
}

function senderLabel(sender) {
  if (typeof sender !== "string") {
    return "Unknown member";
  }

  return sender.replace(/^@/, "").split(":")[0];
}

function formatTime(ts) {
  if (!Number.isFinite(ts) || ts <= 0) {
    return "";
  }

  return new Date(ts).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

const EMPTY_ROWS = [];

function useKeyedState(key, initialValue) {
  const [state, setState] = useState({ key, value: initialValue });
  const current = state.key === key ? state.value : initialValue;
  const setValue = useCallback(
    (updater) =>
      setState((prev) => {
        const base = prev.key === key ? prev.value : initialValue;
        return {
          key,
          value: typeof updater === "function" ? updater(base) : updater,
        };
      }),
    [key, initialValue],
  );
  return [current, setValue];
}

export default function ActualEncryptedGroup(props) {
  return <GroupEncryptedChat key={props.groupId} {...props} />;
}

function GroupEncryptedChat({ groupId, allowed }) {
  const mobileChatRef = useMobileChatViewport();

  const [id, setId] = useState("");
  const [roster, setRoster] = useState(null);
  const historyKey = `${id}:${roster?.roomId || ""}:${roster?.own || ""}:${allowed}:${groupId}`;
  const panelKey = `${id}:${groupId}`;
  const [rows, setRows] = useKeyedState(historyKey, EMPTY_ROWS);

  const [text, setText] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const [candidate, setCandidate] = useState("");
  const [replacement, setReplacement] = useState(null);

  const [limit, setLimit] = useKeyedState(historyKey, 100);
  const [end, setEnd] = useKeyedState(historyKey, false);

  const [sync, setSync] = useKeyedState(historyKey, "Not connected");
  const [query, setQuery] = useKeyedState(panelKey, "");

  const [showSecurity, setShowSecurity] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showEmoji, setShowEmoji] = useKeyedState(panelKey, false);
  const [showMedia, setShowMedia] = useKeyedState(panelKey, false);
  const [showFeatures, setShowFeatures] = useKeyedState(panelKey, false);

  const scope = useRef({ groupId, id, allowed });
  const alive = useRef(true);
  const lock = useRef(false);

  const bottomRef = useRef(null);
  const inputRef = useRef(null);
  const timelineRef = useRef(null);

  useEffect(() => {
    scope.current = {
      groupId,
      id,
      allowed,
    };
  }, [groupId, id, allowed]);

  useEffect(() => {
    alive.current = true;

    return () => {
      alive.current = false;
    };
  }, []);

  // FETCH AND VALIDATE CURRENT GROUP ROSTER

  const refresh = useCallback(async (forRotation = false) => {
    const token = localStorage.getItem("token");

    if (!token || !allowed || !scope.current.allowed || !alive.current) {
      throw Error("Group unavailable");
    }

    const response = await fetch(
      `${api}/api/matrix-group/${encodeURIComponent(groupId)}`,
      {
        headers: {
          Authorization: "Bearer " + token,
        },

        cache: "no-store",
        redirect: "error",

        signal: AbortSignal.timeout(10000),
      },
    );

    if (!response.ok) {
      throw Error(
        "Group roster unavailable; all members must be linked and active",
      );
    }

    const data = validateRoster(await response.json());

    if (
      !alive.current ||
      !scope.current.allowed ||
      scope.current.groupId !== groupId ||
      localStorage.getItem("token") !== token ||
      data.groupId !== groupId
    ) {
      throw Error("Group or session changed");
    }

    if (!forRotation && scope.current.id && data.roomId !== scope.current.id) {
      throw Error("Canonical room changed; reopen or rotate the group room");
    }

    return data;
  }, [allowed, groupId]);

  // SECURE GROUP CONTEXT

  const context = useCallback((client, currentRoster, room = id) => {
    const token = localStorage.getItem("token");

    return {
      client,

      roster: currentRoster,

      id: room,

      refresh: () => refresh(),

      isCurrent: () => {
        try {
          return Boolean(
            token &&
            alive.current &&
            scope.current.allowed &&
            scope.current.groupId === groupId &&
            scope.current.id === room &&
            localStorage.getItem("token") === token &&
            matrixManager.client() === client,
          );
        } catch {
          return false;
        }
      },
    };
  }, [id, groupId, refresh]);

  // EXECUTE SECURE OPERATION

  async function run(fn, forRotation = false) {
    if (lock.current) return;

    lock.current = true;

    setBusy(true);
    setStatus("");

    try {
      const currentRoster = await refresh(forRotation);

      const client = matrixManager.client();

      clientCheck(client, currentRoster);

      if (!alive.current || !scope.current.allowed) {
        throw Error("Group changed");
      }

      await fn(client, currentRoster);
    } catch (error) {
      if (alive.current) {
        setStatus(error.message || "Group operation failed");
      }
    } finally {
      lock.current = false;

      if (alive.current) {
        setBusy(false);
      }
    }
  }

  // OPEN MAPPED GROUP ROOM

  async function openRoom() {
    await run(async (client, currentRoster) => {
      const token = localStorage.getItem("token");

      if (currentRoster.rotationRequired) {
        setShowSecurity(true);

        throw Error("Group membership changed. Creator must rotate the room.");
      }
      const roomId = currentRoster.roomId;

      if (!roomId) {
        setShowSecurity(true);

        throw Error("No mapped room; ask the creator to create or rotate one");
      }

      const room = client.getRoom(roomId);

      if (!room) {
        throw Error("Wait for room invitation sync");
      }

      if (room.getMyMembership() === "invite") {
        const inviter = room.currentState
          .getStateEvents("m.room.member", currentRoster.own)
          ?.getSender();

        if (inviter !== currentRoster.creator) {
          throw Error("Unexpected inviter");
        }

        await client.joinRoom(roomId);
      } else if (room.getMyMembership() !== "join") {
        throw Error("Room membership unavailable");
      }

      if (
        !alive.current ||
        !scope.current.allowed ||
        matrixManager.client() !== client ||
        localStorage.getItem("token") !== token
      ) {
        throw Error("Group or session changed");
      }

      setRows([]);
      setId(roomId);
      setRoster(currentRoster);
      setEnd(false);
      setLimit(100);

      setStatus("Mapped room opened; wait for all members to join");
    });
  }

  // CREATE MAPPED GROUP ROOM

  async function createRoom() {
    await run(async (client, currentRoster) => {
      if (
        currentRoster.roomId ||
        currentRoster.rotationRequired ||
        currentRoster.previousRoomId
      ) {
        throw Error("Existing mapping found; open or rotate the group room");
      }

      if (currentRoster.own !== currentRoster.creator) {
        throw Error("Only the group creator can create a room");
      }

      const token = localStorage.getItem("token");

      const result = await client.createRoom(options(currentRoster));

      if (
        !alive.current ||
        !scope.current.allowed ||
        matrixManager.client() !== client ||
        localStorage.getItem("token") !== token
      ) {
        throw Error("Session changed");
      }

      await bindRoom(
        api,
        "/api/matrix-group/" + encodeURIComponent(groupId),
        result.room_id,
        token,
      );

      if (
        !alive.current ||
        !scope.current.allowed ||
        matrixManager.client() !== client ||
        localStorage.getItem("token") !== token
      ) {
        throw Error("Session changed");
      }

      setRows([]);
      setId(result.room_id);
      setRoster(currentRoster);

      setStatus("Group room mapped");
    });
  }

  // ROTATE GROUP ROOM AFTER MEMBERSHIP CHANGE

  async function rotateRoom() {
    await run(async (client, currentRoster) => {
      if (
        !currentRoster.rotationRequired ||
        currentRoster.own !== currentRoster.creator ||
        !currentRoster.previousRoomId
      ) {
        throw Error("Only the creator may rotate a changed group");
      }

      const confirmed = window.confirm(
        "Retire the old Matrix room for ALL members " +
          "without purging server history?\n\n" +
          "Old history may no longer be accessible " +
          "in this chat.\n\n" +
          "Test recovery before continuing.",
      );

      if (!confirmed) return;

      const token = localStorage.getItem("token");

      const marker = JSON.stringify(options(currentRoster));

      let next =
        replacement?.old === currentRoster.previousRoomId &&
        replacement?.marker === marker
          ? replacement.id
          : null;

      if (!next) {
        const result = await client.createRoom(options(currentRoster));

        next = result.room_id;

        setReplacement({
          old: currentRoster.previousRoomId,
          marker,
          id: next,
        });
      }

      if (
        !alive.current ||
        !scope.current.allowed ||
        matrixManager.client() !== client ||
        localStorage.getItem("token") !== token
      ) {
        throw Error("Session changed");
      }

      const response = await fetch(
        `${api}/api/matrix-group/${encodeURIComponent(groupId)}`,
        {
          method: "POST",

          headers: {
            Authorization: "Bearer " + token,
            "Content-Type": "application/json",
          },

          body: JSON.stringify({
            roomId: next,

            rotate: true,

            expectedOldRoom: currentRoster.previousRoomId,

            confirmShutdown: true,
          }),

          redirect: "error",
          cache: "no-store",

          signal: AbortSignal.timeout(120000),
        },
      );

      if (!response.ok) {
        throw Error(
          "Rotation incomplete; refresh mapping and " +
            "contact administrator if needed. " +
            "Do not use the old room.",
        );
      }

      const updated = validateRoster(await response.json());

      if (
        updated.groupId !== groupId ||
        updated.roomId !== next ||
        updated.rotationRequired
      ) {
        throw Error("Mapping mismatch");
      }

      if (
        !alive.current ||
        !scope.current.allowed ||
        matrixManager.client() !== client ||
        localStorage.getItem("token") !== token
      ) {
        return;
      }

      setRows([]);
      setText("");
      setQuery("");

      setShowMedia(false);
      setShowFeatures(false);
      setShowEmoji(false);

      setSync("Not connected");

      setId(next);
      setRoster(updated);

      setReplacement(null);

      setStatus(
        "Old room retired; new room mapped. " +
          "All members must join and verify.",
      );
    }, true);
  }

  // CLOSE CURRENT ROOM LOCALLY

  function closeRoom() {
    if (busy) return;

    setId("");
    setRoster(null);
    setRows([]);
    setText("");
    setQuery("");

    setSync("Not connected");

    setShowMedia(false);
    setShowFeatures(false);
    setShowEmoji(false);

    setStatus("Room closed locally. Open mapped group room again.");
  }

  // REGISTER EXISTING ROOM

  async function registerRoom() {
    await run(async (client, currentRoster) => {
      if (
        currentRoster.own !== currentRoster.creator ||
        currentRoster.roomId ||
        currentRoster.rotationRequired ||
        currentRoster.previousRoomId
      ) {
        throw Error("Group creator required; room must be unmapped");
      }

      if (!candidate.trim()) {
        throw Error("Enter an existing room ID");
      }

      const token = localStorage.getItem("token");

      await bindRoom(
        api,
        "/api/matrix-group/" + encodeURIComponent(groupId),
        candidate.trim(),
        token,
      );

      if (
        !alive.current ||
        !scope.current.allowed ||
        matrixManager.client() !== client ||
        localStorage.getItem("token") !== token
      ) {
        throw Error("Session changed");
      }

      setCandidate("");

      setStatus("Existing room mapped; press Open mapped group room");
    });
  }

  // VERIFY GROUP TRUST

  async function checkTrust() {
    await run(async (client) => {
      if (!roster || !id) {
        throw Error("Open group room first");
      }

      await guardGroup(context(client, roster), true);

      setStatus("Group trust checks passed");
    });
  }

  // LOAD ENCRYPTED MESSAGE HISTORY

  useEffect(() => {
    if (!roster || !id || !allowed) return;

    let stopped = false;
    let running = false;

    async function update() {
      if (running) return;

      running = true;

      try {
        const client = matrixManager.client();

        const ctx = context(client, roster);

        const room = await guardGroup(ctx);

        if (!stopped && ctx.isCurrent()) {
          const messages = groupRows(room, roster).map(({ file, ...row }) => ({
            ...row,
            attachment: Boolean(file),
          }));

          setRows(messages);

          setEnd(room.oldState?.paginationToken === null);

          setSync(client.getSyncState());
        }
      } catch {
        if (!stopped && alive.current) {
          setRows([]);
          setSync("Unavailable / reconnecting");
        }

        throw Error("History unavailable");
      } finally {
        running = false;
      }
    }

    const stop = startHistoryRefresh(update);

    return () => {
      stopped = true;
      stop();
    };
  }, [id, roster, allowed, groupId, context, setRows, setEnd, setSync]);

  // AUTO SCROLL NEAR BOTTOM

  const lastMessageId = rows.at(-1)?.id;

  useEffect(() => {
    const timeline = timelineRef.current;

    if (!timeline) return;

    const distance =
      timeline.scrollHeight - timeline.scrollTop - timeline.clientHeight;

    if (distance < 180) {
      bottomRef.current?.scrollIntoView({
        block: "end",
      });
    }
  }, [lastMessageId]);

  // LOAD OLDER GROUP EVENTS

  async function olderMessages() {
    await run(async (client) => {
      if (!roster || !id) {
        throw Error("Group room unavailable");
      }

      const ctx = context(client, roster);

      const room = await guardedPage({
        client,

        room: id,

        guard: () => guardGroup(ctx),

        isCurrent: ctx.isCurrent,
      });

      if (ctx.isCurrent()) {
        setRows(
          groupRows(room, roster).map(({ file, ...row }) => ({
            ...row,
            attachment: Boolean(file),
          })),
        );

        setLimit((value) => Math.min(10000, value + 30));

        const finished = room.oldState?.paginationToken === null;

        setEnd(finished);

        setStatus(
          finished
            ? "Beginning of available history"
            : "Older group events loaded",
        );
      }
    });
  }

  // CURRENT MATRIX CLIENT

  let featureClient = null;

  try {
    featureClient = matrixManager.client();
  } catch {
    // Matrix device is disconnected.
  }

  const { connectionStatus } = useAutomaticMatrix({
    allowed,
    roomId: id,
    busy,
    openRoom,
  });

  const connected = Boolean(
    allowed && id && roster && featureClient && sync === "SYNCING",
  );

  const myMember = roster?.members.find((member) => member.user === roster.own);

  const canSend = Boolean(
    connected &&
    myMember &&
    (!roster.onlyAdminsCanSend || myMember.role === "admin"),
  );

  // SEND ENCRYPTED GROUP MESSAGE

  async function handleSend(event) {
    event.preventDefault();

    if (!canSend || busy || !text.trim()) {
      return;
    }

    const message = text;

    await run(async (client) => {
      const ctx = context(client, roster);

      await sendGroupText(ctx, message);

      if (!ctx.isCurrent()) return;

      setText("");
      setShowEmoji(false);

      setStatus("Encrypted wire event confirmed");

      inputRef.current?.focus();

      bottomRef.current?.scrollIntoView({
        block: "end",
      });
    });
  }

  // DOWNLOAD VERIFIED ENCRYPTED ATTACHMENT

  async function downloadAttachment(messageId) {
    await run(async (client) => {
      const ctx = context(client, roster);

      const result = await downloadGroupFile(ctx, messageId);

      if (!ctx.isCurrent()) {
        throw Error("Group changed");
      }

      const url = URL.createObjectURL(
        new Blob([result.data], {
          type: "application/octet-stream",
        }),
      );

      const anchor = document.createElement("a");

      try {
        anchor.href = url;
        anchor.download = result.name;

        document.body.append(anchor);

        anchor.click();
      } finally {
        anchor.remove();

        setTimeout(() => {
          URL.revokeObjectURL(url);
        }, 30000);
      }

      setStatus("Integrity verified; download started");
    });
  }

  // ADD EMOJI

  function addEmoji(emoji) {
    if (!canSend || busy) return;

    setText((previous) => (previous + emoji).slice(0, 4000));

    inputRef.current?.focus();
  }

  // LOCAL SEARCH

  const normalizedQuery = query.trim().toLowerCase();

  const filteredRows = rows.filter((message) => {
    if (!normalizedQuery) return true;

    const searchable = [message.text, message.name, senderLabel(message.sender)]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    return searchable.includes(normalizedQuery);
  });

  const visibleRows = connected ? recentRows(filteredRows, limit) : [];

  function panelContext() {
    return context(featureClient, roster);
  }

  function panelIsCurrent() {
    try {
      const token = localStorage.getItem("token");
      return Boolean(
        token &&
        alive.current &&
        scope.current.allowed &&
        scope.current.groupId === groupId &&
        scope.current.id === id &&
        localStorage.getItem("token") === token &&
        matrixManager.client() === featureClient,
      );
    } catch {
      return false;
    }
  }

  return (
    <section
      ref={mobileChatRef}
      className="mc-private-chat mc-group-chat mc-responsive-chat"
    >
      {/* GROUP SECURITY TOOLBAR */}

      <div className="mc-chat-toolbar">
        <div className="mc-security-label">
          <GroupIcon name="lock" size={15} />

          <span>
            {connected
              ? "End-to-end encrypted group"
              : "Encrypted group setup required"}
          </span>

          {connected && (
            <span className="mc-group-member-count">
              <GroupIcon name="users" size={14} />
              {roster.members.length}
            </span>
          )}
        </div>

        <div className="mc-toolbar-actions">
          <button
            type="button"
            className="mc-icon-button"
            title="Search group messages"
            aria-label="Search group messages"
            aria-expanded={showSearch}
            onClick={() => setShowSearch((value) => !value)}
          >
            <GroupIcon name="search" />
          </button>

          <button
            type="button"
            className="mc-icon-button"
            title="Group encryption settings"
            aria-label="Group encryption settings"
            aria-expanded={showSecurity}
            onClick={() => setShowSecurity((value) => !value)}
          >
            <GroupIcon name="settings" />
          </button>
        </div>
      </div>

      {/* SEARCH BOX */}

      {showSearch && (
        <div className="mc-search-box">
          <GroupIcon name="search" />

          <input
            value={query}
            disabled={!allowed}
            placeholder="Search group messages..."
            aria-label="Search group messages"
            onChange={(event) => setQuery(event.target.value)}
          />

          <button
            type="button"
            className="mc-icon-button"
            aria-label="Close search"
            onClick={() => {
              setQuery("");
              setShowSearch(false);
            }}
          >
            <GroupIcon name="close" />
          </button>
        </div>
      )}

      {/* GROUP ENCRYPTION SETTINGS */}

      {showSecurity && (
        <div className="mc-security-panel">
          <div className="mc-panel-heading">
            <strong>Group encryption settings</strong>

            <button
              type="button"
              className="mc-icon-button"
              aria-label="Close settings"
              onClick={() => setShowSecurity(false)}
            >
              <GroupIcon name="close" />
            </button>
          </div>

          <p>Connection: {sync}</p>

          <p>
            All group members must join and verify their Matrix devices before
            sending.
          </p>

          {roster && (
            <p>
              Members: {roster.members.length}
              {" · "}
              Your role: {myMember?.role || "Unknown"}
            </p>
          )}

          <div className="mc-action-buttons">
            <button
              type="button"
              className="mc-action-button"
              disabled={busy || !allowed}
              onClick={openRoom}
            >
              Open mapped group room
            </button>

            <button
              type="button"
              className="mc-action-button"
              disabled={busy || !allowed || Boolean(id)}
              onClick={createRoom}
            >
              Create mapped group room
            </button>

            <button
              type="button"
              className="mc-action-button"
              disabled={busy || !allowed || !id || !roster}
              onClick={checkTrust}
            >
              Check group trust
            </button>
          </div>

          <div className="mc-group-security-warning">
            <GroupIcon name="shield" size={20} />

            <div>
              <strong>Membership security</strong>

              <p>
                If the group roster changes, the creator must rotate the
                encrypted room before sending resumes.
              </p>
            </div>
          </div>

          <div className="mc-action-buttons">
            <button
              type="button"
              className="mc-group-rotation-button"
              disabled={busy || !allowed}
              onClick={rotateRoom}
            >
              Rotate changed group room
            </button>

            <button
              type="button"
              className="mc-secondary-button"
              disabled={busy}
              onClick={closeRoom}
            >
              Close current room locally
            </button>
          </div>

          <details>
            <summary>Register existing encrypted group room</summary>

            <input
              className="mc-room-input"
              value={candidate}
              placeholder="Existing group room ID"
              aria-label="Existing group room ID"
              onChange={(event) => setCandidate(event.target.value.trim())}
            />

            <button
              type="button"
              className="mc-action-button"
              disabled={busy || !allowed || Boolean(id) || !candidate}
              onClick={registerRoom}
            >
              Register existing group room
            </button>
          </details>
        </div>
      )}

      {/* GROUP MESSAGE TIMELINE */}

      <div
        className="mc-chat-timeline mc-group-timeline"
        ref={timelineRef}
        role="log"
        aria-label="Encrypted group messages"
      >
        <div className="mc-encryption-notice">
          <GroupIcon name="lock" size={14} />

          <span>
            New group messages use end-to-end encryption. Legacy messages are
            not E2EE.
          </span>
        </div>

        {/* GROUP UNAVAILABLE */}

        {!allowed && (
          <div className="mc-empty-state">
            <div className="mc-empty-icon">
              <GroupIcon name="shield" size={32} />
            </div>

            <h3>Group unavailable</h3>

            <p>You cannot currently access this encrypted group.</p>
          </div>
        )}

        {/* CONNECTION REQUIRED */}

        {allowed && !connected && (
          <div className="mc-empty-state">
            <div className="mc-empty-icon">
              <GroupIcon name="users" size={34} />
            </div>

            <h3>Start encrypted group chat</h3>

            <p role="status">{connectionStatus}</p>

            <p>All group members must join and verify their Matrix devices.</p>

            <button
              type="button"
              className="mc-action-button"
              disabled={busy}
              onClick={openRoom}
            >
              Open encrypted group chat
            </button>

            <button
              type="button"
              className="mc-secondary-button"
              onClick={() => setShowSecurity(true)}
            >
              Group security settings
            </button>
          </div>
        )}

        {/* HISTORY PAGINATION */}

        {connected && (
          <div className="mc-history-actions">
            {!end && (
              <button type="button" disabled={busy} onClick={olderMessages}>
                Load older messages
              </button>
            )}

            {limit < 10000 && filteredRows.length > limit && (
              <button
                type="button"
                onClick={() =>
                  setLimit((value) => Math.min(10000, value + 100))
                }
              >
                Show more messages
              </button>
            )}
          </div>
        )}

        {/* EMPTY GROUP CHAT */}

        {connected && visibleRows.length === 0 && (
          <div className="mc-empty-state">
            <p>
              {query
                ? "No matching group messages"
                : "No encrypted group messages yet"}
            </p>
          </div>
        )}

        {/* MESSAGE BUBBLES */}

        {connected &&
          visibleRows.map((message) => {
            const mine = message.sender === roster.own;

            const member = roster.members.find(
              (item) => item.user === message.sender,
            );

            const label = senderLabel(message.sender);

            return (
              <div
                key={message.id}
                className={
                  "mc-message-row " + (mine ? "mc-outgoing" : "mc-incoming")
                }
              >
                {!mine && (
                  <div
                    className="mc-group-avatar"
                    style={{
                      backgroundColor: senderColor(message.sender),
                    }}
                    aria-hidden="true"
                  >
                    {label.slice(0, 1).toUpperCase()}
                  </div>
                )}

                <div className="mc-message-bubble">
                  {!mine && (
                    <div className="mc-group-sender">
                      <span
                        className="mc-group-sender-name"
                        style={{
                          color: senderColor(message.sender),
                        }}
                        title={message.sender}
                      >
                        {label}
                      </span>

                      {member?.role === "admin" && (
                        <span className="mc-group-admin-label">Admin</span>
                      )}
                    </div>
                  )}

                  {message.attachment ? (
                    <div className="mc-group-attachment">
                      <div className="mc-group-file-icon">
                        <GroupIcon name="file" size={28} />
                      </div>

                      <div className="mc-group-file-info">
                        <strong>{message.name || "Attachment"}</strong>

                        <span>
                          {Number.isFinite(message.size)
                            ? (message.size / 1024).toFixed(1) + " KB"
                            : ""}
                        </span>

                        <span>Encrypted attachment</span>
                      </div>

                      <button
                        type="button"
                        className="mc-icon-button"
                        disabled={busy}
                        title="Verify and download"
                        aria-label="Verify and download attachment"
                        onClick={() => downloadAttachment(message.id)}
                      >
                        <GroupIcon name="download" size={22} />
                      </button>
                    </div>
                  ) : (
                    <div className="mc-message-text">{message.text}</div>
                  )}

                  <div className="mc-message-meta">
                    <span>{formatTime(message.ts)}</span>

                    <GroupIcon name="lock" size={12} />
                  </div>
                </div>
              </div>
            );
          })}

        <div ref={bottomRef} />
      </div>

      {/* ENCRYPTED MEDIA AND VOICE PANEL */}

      {connected && showMedia && (
        <div className="mc-extra-panel">
          <div className="mc-panel-heading">
            <strong>Encrypted group attachments</strong>

            <button
              type="button"
              className="mc-icon-button"
              aria-label="Close attachments"
              onClick={() => setShowMedia(false)}
            >
              <GroupIcon name="close" />
            </button>
          </div>

          <EncryptedMediaPanel
            key={`media:${groupId}:${id}:` + JSON.stringify(roster)}
            client={featureClient}
            id={id}
            isCurrent={panelIsCurrent}
            adapter={{
              check: () => guardGroup(panelContext()),

              rows: (room) => groupRows(room, roster).filter((row) => row.file),

              send: (file) => sendGroupFile(panelContext(), file),

              download: (eventId) => downloadGroupFile(panelContext(), eventId),
            }}
          />
        </div>
      )}

      {/* MESSAGE ACTIONS */}

      {connected && showFeatures && (
        <div className="mc-extra-panel">
          <div className="mc-panel-heading">
            <strong>Group message actions</strong>

            <button
              type="button"
              className="mc-icon-button"
              aria-label="Close message actions"
              onClick={() => setShowFeatures(false)}
            >
              <GroupIcon name="close" />
            </button>
          </div>

          <EncryptedFeaturesPanel
            key={`features:${groupId}:${id}:` + JSON.stringify(roster)}
            context={{
              client: featureClient,

              id,

              own: roster.own,

              members: roster.members.map((member) => member.user),

              isCurrent: panelIsCurrent,

              guard: () => guardGroup(panelContext(), true),
            }}
          />
        </div>
      )}

      {/* OPERATION STATUS */}

      {status && (
        <div className="mc-operation-status" role="status">
          <span>{status}</span>

          <button
            type="button"
            className="mc-icon-button"
            aria-label="Dismiss status"
            onClick={() => setStatus("")}
          >
            <GroupIcon name="close" size={16} />
          </button>
        </div>
      )}

      {/* ADMIN ONLY NOTICE */}

      {connected && !canSend && (
        <div className="mc-group-admin-notice">
          <GroupIcon name="lock" size={17} />

          <span>Only group admins can send messages.</span>
        </div>
      )}

      {/* EMOJI PICKER */}

      {canSend && showEmoji && (
        <div className="mc-emoji-picker">
          {EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              disabled={busy}
              aria-label={`Insert ${emoji}`}
              onClick={() => addEmoji(emoji)}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {/* GROUP MESSAGE COMPOSER */}

      <div className="mc-composer-area">
        {connected && (
          <div className="mc-composer-tools">
            <button
              type="button"
              onClick={() => {
                setShowFeatures((value) => !value);
                setShowMedia(false);
              }}
            >
              Message actions
            </button>

            <button
              type="button"
              onClick={() => {
                setShowMedia((value) => !value);
                setShowFeatures(false);
              }}
            >
              <GroupIcon name="file" size={15} />
              Media
            </button>

            <button
              type="button"
              onClick={() =>
                bottomRef.current?.scrollIntoView({
                  block: "end",
                  behavior: "smooth",
                })
              }
            >
              <GroupIcon name="down" size={15} />
              Latest
            </button>
          </div>
        )}

        <form className="mc-chat-composer" onSubmit={handleSend}>
          <div className="mc-message-input-box">
            <button
              type="button"
              className="mc-icon-button"
              disabled={!canSend || busy}
              title="Emoji"
              aria-label="Choose emoji"
              onClick={() => setShowEmoji((value) => !value)}
            >
              <GroupIcon name="smile" />
            </button>

            <textarea
              ref={inputRef}
              className="mc-message-input"
              aria-label="Encrypted group message"
              value={text}
              rows={1}
              maxLength={4000}
              disabled={!canSend || busy}
              placeholder={
                !connected
                  ? "Connect encrypted group first"
                  : !canSend
                    ? "Only admins can send"
                    : "Message..."
              }
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();

                  handleSend(event);
                }
              }}
            />

            <button
              type="button"
              className="mc-icon-button"
              disabled={!canSend || busy}
              title="Attachment"
              aria-label="Open encrypted attachments"
              onClick={() => {
                setShowMedia((value) => !value);
                setShowFeatures(false);
              }}
            >
              <GroupIcon name="clip" />
            </button>
          </div>

          {text.trim() ? (
            <button
              type="submit"
              className="mc-send-button"
              disabled={!canSend || busy}
              title="Send encrypted group message"
              aria-label="Send encrypted group message"
            >
              <GroupIcon name="send" size={22} />
            </button>
          ) : (
            <button
              type="button"
              className="mc-send-button"
              disabled={!canSend || busy}
              title="Record group voice message"
              aria-label="Open group voice recording"
              onClick={() => {
                setShowMedia(true);
                setShowFeatures(false);
              }}
            >
              <GroupIcon name="mic" size={23} />
            </button>
          )}
        </form>
      </div>
    </section>
  );
}
