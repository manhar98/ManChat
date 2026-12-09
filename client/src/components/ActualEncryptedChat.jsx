import { useCallback, useState, useEffect, useRef } from "react";

import { matrixManager } from "../matrix/cryptoClient.js";
import useMobileChatViewport from "../hooks/useMobileChatViewport.js";
import "./ActualEncryptedChat.css";
import "../styles/mobileChat.css";

import {
  pairValid,
  roomOptions,
  checkClient,
  checkRoom,
  sendPrivate,
} from "../matrix/actualPersonal.mjs";

import {
  historyRows,
  searchHistory,
  loadOlder,
} from "../matrix/actualHistory.mjs";

import {
  startHistoryRefresh,
  recentRows,
} from "../matrix/historyScheduler.mjs";

import { bindRoom } from "../matrix/roomMapping.mjs";
import { guard } from "../matrix/actualMedia.mjs";

import CrossSigningPanel from "./CrossSigningPanel.jsx";
import EncryptedMediaPanel from "./EncryptedMediaPanel.jsx";
import EncryptedFeaturesPanel from "./EncryptedFeaturesPanel.jsx";
import useAutomaticMatrix from "../hooks/useAutomaticMatrix.js";

import "./ActualEncryptedChat.css";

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

function ChatIcon({ name, size = 22 }) {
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

    down: (
      <>
        <path d="M12 4v16M5 13l7 7 7-7" />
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

export default function ActualEncryptedChat(props) {
  return <PersonalEncryptedChat key={props.peerId} {...props} />;
}

function PersonalEncryptedChat({ peerId, allowed }) {
  const mobileChatRef = useMobileChatViewport();

  const [room, setRoom] = useState("");
  const [pair, setPair] = useState(null);
  const [text, setText] = useState("");
  const historyKey = `${room}:${pair?.own || ""}:${pair?.peer || ""}:${allowed}:${peerId}`;
  const roomKey = `${room}:${peerId}`;
  const [rows, setRows] = useKeyedState(historyKey, EMPTY_ROWS);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const [query, setQuery] = useKeyedState(historyKey, "");
  const [end, setEnd] = useKeyedState(historyKey, false);
  const [sync, setSync] = useKeyedState(historyKey, "Not connected");

  const [candidate, setCandidate] = useState("");
  const [limit, setLimit] = useKeyedState(roomKey, 100);

  const [showSecurity, setShowSecurity] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showMedia, setShowMedia] = useState(false);
  const [showFeatures, setShowFeatures] = useState(false);

  const locked = useRef(false);
  const alive = useRef(true);
  const scope = useRef({ room, peerId, allowed });

  const bottomRef = useRef(null);
  const inputRef = useRef(null);
  const timelineRef = useRef(null);

  useEffect(() => {
    scope.current = {
      room,
      peerId,
      allowed,
    };
  }, [room, peerId, allowed]);

  useEffect(() => {
    alive.current = true;

    return () => {
      alive.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!allowed || !scope.current.allowed) {
      throw Error("Contact unavailable");
    }

    const token = localStorage.getItem("token");

    if (!token) {
      throw Error("Login required");
    }

    const response = await fetch(
      api + "/api/matrix-peer/" + encodeURIComponent(peerId),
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
      throw Error("Contact mapping unavailable");
    }

    const data = pairValid(await response.json());

    if (scope.current.room && data.roomId !== scope.current.room) {
      throw Error("Canonical room changed");
    }

    if (!alive.current || localStorage.getItem("token") !== token) {
      throw Error("Chat or session changed");
    }

    return data;
  }, [allowed, peerId]);

  async function run(fn) {
    if (locked.current) return;

    locked.current = true;

    setBusy(true);
    setStatus("");

    try {
      const p = await refresh();

      const c = matrixManager.client();

      checkClient(c, p);

      if (!alive.current) {
        throw Error("Contact changed");
      }

      setPair(p);

      await fn(c, p);
    } catch (error) {
      if (alive.current) {
        setStatus(error.message || "Encrypted operation failed");
      }
    } finally {
      locked.current = false;

      if (alive.current) {
        setBusy(false);
      }
    }
  }

  async function openRoom() {
    await run(async (c, p) => {
      const id = p.roomId;

      if (!id) {
        setStatus("No mapped room. Create or register a room first.");

        setShowSecurity(true);

        return;
      }

      const r = c.getRoom(id);

      if (!r) {
        throw Error("Wait for room invitation sync");
      }

      if (r.getMyMembership() === "invite") {
        const inviter = r.currentState
          .getStateEvents("m.room.member", p.own)
          ?.getSender();

        if (inviter !== p.peer) {
          throw Error("Unexpected inviter");
        }

        await c.joinRoom(id);
      } else if (r.getMyMembership() !== "join") {
        throw Error("Room membership unavailable");
      }

      if (
        !alive.current ||
        !scope.current.allowed ||
        matrixManager.client() !== c
      ) {
        throw Error("Chat changed");
      }

      setRoom(id);

      setStatus("Mapped room opened; wait for both members to join");
    });
  }

  async function createRoom() {
    await run(async (c, p) => {
      if (p.roomId) {
        throw Error("Room already mapped; use Open mapped room");
      }

      const token = localStorage.getItem("token");

      const result = await c.createRoom({
        ...roomOptions(p),
        room_version: "11",
      });

      if (
        !alive.current ||
        !scope.current.allowed ||
        matrixManager.client() !== c ||
        localStorage.getItem("token") !== token
      ) {
        throw Error("Session changed");
      }

      await bindRoom(
        api,
        "/api/matrix-peer/" + encodeURIComponent(peerId),
        result.room_id,
        token,
      );

      if (!alive.current) return;

      setRoom(result.room_id);

      setStatus("Room mapped; contact can open it automatically");
    });
  }

  async function registerRoom() {
    await run(async (c, p) => {
      if (p.roomId) {
        throw Error("Room already mapped");
      }

      if (!candidate.trim()) {
        throw Error("Enter an existing room ID");
      }

      await bindRoom(
        api,
        "/api/matrix-peer/" + encodeURIComponent(peerId),
        candidate,
        localStorage.getItem("token"),
      );

      if (!alive.current) return;

      setStatus("Existing room mapped; press Open mapped room");

      setCandidate("");
    });
  }

  useEffect(() => {
    if (!room || !pair || !allowed) return;

    let cancelled = false;
    let running = false;

    async function update() {
      if (running) return;

      running = true;

      try {
        const c = matrixManager.client();
        const latest = await refresh();

        if (latest.own !== pair.own || latest.peer !== pair.peer) {
          throw Error("Account mapping changed");
        }

        const r = await checkRoom(c, room, pair);

        if (!cancelled && alive.current) {
          setRows(historyRows(r, pair));

          setEnd(r.oldState?.paginationToken === null);

          setSync(c.getSyncState());
        }
      } catch {
        if (!cancelled && alive.current) {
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
      cancelled = true;
      stop();
    };
  }, [room, pair, allowed, peerId, refresh, setRows, setEnd, setSync]);

  const lastMessageId = rows.at(-1)?.id;

  useEffect(() => {
    const timeline = timelineRef.current;

    if (!timeline) return;

    const distance =
      timeline.scrollHeight - timeline.scrollTop - timeline.clientHeight;

    if (distance < 160) {
      bottomRef.current?.scrollIntoView({
        block: "end",
      });
    }
  }, [lastMessageId]);

  async function olderMessages() {
    await run(async (c, p) => {
      const snapshot = scope.current;

      const isCurrent = () =>
        alive.current &&
        scope.current.room === snapshot.room &&
        scope.current.peerId === snapshot.peerId &&
        scope.current.allowed &&
        matrixManager.client() === c;

      const result = await loadOlder({
        client: c,
        id: room,
        pair: p,
        refresh,
        isCurrent,
      });

      if (isCurrent()) {
        setRows(result.rows);

        setLimit((v) => Math.min(10000, v + 30));

        setEnd(result.end);

        setStatus(
          result.end ? "Beginning of available history" : "Older events loaded",
        );
      }
    });
  }

  async function handleSend(event) {
    event.preventDefault();

    if (!text.trim() || busy || !allowed || !room || sync !== "SYNCING") {
      return;
    }

    const message = text;

    await run(async (c, p) => {
      await sendPrivate({
        client: c,
        id: room,
        pair: p,
        text: message,

        refresh: async () => {
          if (
            !alive.current ||
            !scope.current.allowed ||
            matrixManager.client() !== c
          ) {
            throw Error("Chat changed");
          }

          return refresh();
        },
      });

      if (!alive.current) return;

      setText("");

      setStatus("Encrypted wire event confirmed");

      setShowEmoji(false);

      inputRef.current?.focus();

      bottomRef.current?.scrollIntoView({
        block: "end",
      });
    });
  }

  function addEmoji(emoji) {
    setText((previous) => (previous + emoji).slice(0, 4000));

    inputRef.current?.focus();
  }

  let mediaClient = null;

  try {
    mediaClient = matrixManager.client();
  } catch {
    // Matrix device is disconnected.
  }

  const connected = Boolean(
    allowed && room && pair && mediaClient && sync === "SYNCING",
  );

  const { connectionStatus } = useAutomaticMatrix({
    allowed,
    roomId: room,
    busy,
    openRoom,
  });

  const visibleRows = allowed
    ? recentRows(searchHistory(rows, query), limit)
    : [];

  function isCurrent() {
    return (
      alive.current &&
      scope.current.room === room &&
      scope.current.peerId === peerId &&
      scope.current.allowed &&
      matrixManager.client() === mediaClient
    );
  }

  return (
    <section ref={mobileChatRef} className="mc-private-chat mc-responsive-chat">
      {/* CHAT SECURITY BAR */}

      <div className="mc-chat-toolbar">
        <div className="mc-security-label">
          <ChatIcon name="lock" size={15} />

          <span>
            {connected
              ? "End-to-end encrypted chat"
              : "Encrypted chat setup required"}
          </span>
        </div>

        <div className="mc-toolbar-actions">
          <button
            type="button"
            className="mc-icon-button"
            title="Search messages"
            aria-label="Search messages"
            aria-expanded={showSearch}
            onClick={() => setShowSearch((v) => !v)}
          >
            <ChatIcon name="search" />
          </button>

          <button
            type="button"
            className="mc-icon-button"
            title="Encryption settings"
            aria-label="Encryption settings"
            aria-expanded={showSecurity}
            onClick={() => setShowSecurity((v) => !v)}
          >
            <ChatIcon name="settings" />
          </button>
        </div>
      </div>

      {/* SEARCH */}

      {showSearch && (
        <div className="mc-search-box">
          <ChatIcon name="search" />

          <input
            value={query}
            disabled={!allowed}
            placeholder="Search encrypted messages..."
            aria-label="Search encrypted messages"
            onChange={(e) => setQuery(e.target.value)}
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
            <ChatIcon name="close" />
          </button>
        </div>
      )}

      {/* ROOM AND SECURITY SETTINGS */}

      {showSecurity && (
        <div className="mc-security-panel">
          <div className="mc-panel-heading">
            <strong>Encryption settings</strong>

            <button
              type="button"
              className="mc-icon-button"
              aria-label="Close settings"
              onClick={() => setShowSecurity(false)}
            >
              <ChatIcon name="close" />
            </button>
          </div>

          <p>Connection: {sync}</p>

          <p>Verified Matrix devices are required for encrypted sending.</p>

          <div className="mc-action-buttons">
            <button
              type="button"
              className="mc-action-button"
              disabled={busy || !allowed}
              onClick={openRoom}
            >
              Open mapped room
            </button>

            <button
              type="button"
              className="mc-action-button"
              disabled={busy || !allowed || !!room}
              onClick={createRoom}
            >
              Create mapped room
            </button>
          </div>

          <details>
            <summary>Register existing encrypted room</summary>

            <input
              className="mc-room-input"
              value={candidate}
              aria-label="Existing Matrix room ID"
              placeholder="Enter existing room ID"
              onChange={(e) => setCandidate(e.target.value.trim())}
            />

            <button
              type="button"
              className="mc-action-button"
              disabled={busy || !allowed || !!room || !candidate}
              onClick={registerRoom}
            >
              Register existing room
            </button>
          </details>

          {pair && room && allowed && (
            <CrossSigningPanel
              key={`${pair.own}:${pair.peer}:${room}`}
              pair={pair}
              room={room}
              allowed={allowed}
              refresh={refresh}
            />
          )}
        </div>
      )}

      {/* MESSAGE TIMELINE */}

      <div
        className="mc-chat-timeline"
        ref={timelineRef}
        role="log"
        aria-label="Encrypted messages"
      >
        <div className="mc-encryption-notice">
          <ChatIcon name="lock" size={14} />

          <span>
            New messages use end-to-end encryption. Legacy messages are not
            E2EE.
          </span>
        </div>

        {!allowed && (
          <div className="mc-empty-state">
            <h3>Contact unavailable</h3>
            <p>Sending messages to this contact is currently unavailable.</p>
          </div>
        )}

        {allowed && !connected && (
          <div className="mc-empty-state">
            <div className="mc-empty-icon">
              <ChatIcon name="lock" size={32} />
            </div>

            <h3>Start encrypted chat</h3>

            <p role="status">{connectionStatus}</p>

            <p>
              Connect your Matrix device manually if automatic connection is
              unavailable.
            </p>

            <button
              type="button"
              className="mc-action-button"
              disabled={busy}
              onClick={openRoom}
            >
              Open encrypted chat
            </button>

            <button
              type="button"
              className="mc-secondary-button"
              onClick={() => setShowSecurity(true)}
            >
              Chat security settings
            </button>
          </div>
        )}

        {connected && (
          <div className="mc-history-actions">
            {!end && (
              <button type="button" disabled={busy} onClick={olderMessages}>
                Load older messages
              </button>
            )}

            {limit < 10000 && rows.length > limit && (
              <button
                type="button"
                onClick={() => setLimit((v) => Math.min(10000, v + 100))}
              >
                Show more messages
              </button>
            )}
          </div>
        )}

        {connected && visibleRows.length === 0 && (
          <div className="mc-empty-state">
            <p>
              {query ? "No matching messages" : "No encrypted messages yet"}
            </p>
          </div>
        )}

        {connected &&
          visibleRows.map((message) => {
            const mine = message.sender === pair?.own;

            const time =
              message.ts > 0
                ? new Date(message.ts).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : "";

            return (
              <div
                key={message.id}
                className={
                  "mc-message-row " + (mine ? "mc-outgoing" : "mc-incoming")
                }
              >
                <div className="mc-message-bubble">
                  <div className="mc-message-text">{message.text}</div>

                  <div className="mc-message-meta">
                    <span>{time}</span>
                    <ChatIcon name="lock" size={12} />
                  </div>
                </div>
              </div>
            );
          })}

        <div ref={bottomRef} />
      </div>

      {/* ENCRYPTED MEDIA AND VOICE */}

      {connected && showMedia && (
        <div className="mc-extra-panel">
          <div className="mc-panel-heading">
            <strong>Encrypted attachments</strong>

            <button
              type="button"
              className="mc-icon-button"
              aria-label="Close attachments"
              onClick={() => setShowMedia(false)}
            >
              <ChatIcon name="close" />
            </button>
          </div>

          <EncryptedMediaPanel
            key={`${pair.own}:${pair.peer}:${room}`}
            client={mediaClient}
            id={room}
            pair={pair}
            refresh={refresh}
            isCurrent={isCurrent}
          />
        </div>
      )}

      {/* ENCRYPTED MESSAGE ACTIONS */}

      {connected && showFeatures && (
        <div className="mc-extra-panel">
          <div className="mc-panel-heading">
            <strong>Message actions</strong>

            <button
              type="button"
              className="mc-icon-button"
              aria-label="Close message actions"
              onClick={() => setShowFeatures(false)}
            >
              <ChatIcon name="close" />
            </button>
          </div>

          <EncryptedFeaturesPanel
            key={`features:${pair.own}:${pair.peer}:${room}`}
            context={{
              client: mediaClient,
              id: room,
              own: pair.own,

              members: [pair.own, pair.peer],

              isCurrent,

              guard: () =>
                guard({
                  client: mediaClient,
                  id: room,
                  pair,
                  refresh,
                  isCurrent,
                }),
            }}
          />
        </div>
      )}

      {/* STATUS MESSAGE */}

      {status && (
        <div className="mc-operation-status" role="status">
          <span>{status}</span>

          <button
            type="button"
            className="mc-icon-button"
            aria-label="Dismiss status"
            onClick={() => setStatus("")}
          >
            <ChatIcon name="close" size={16} />
          </button>
        </div>
      )}

      {/* EMOJI PICKER */}

      {connected && showEmoji && (
        <div className="mc-emoji-picker">
          {EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              disabled={busy}
              onClick={() => addEmoji(emoji)}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {/* MESSAGE COMPOSER */}

      <div className="mc-composer-area">
        {connected && (
          <div className="mc-composer-tools">
            <button type="button" onClick={() => setShowFeatures((v) => !v)}>
              Message actions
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
              <ChatIcon name="down" size={16} />
              Latest
            </button>
          </div>
        )}

        <form className="mc-chat-composer" onSubmit={handleSend}>
          <div className="mc-message-input-box">
            <button
              type="button"
              className="mc-icon-button"
              disabled={!connected || busy}
              title="Emoji"
              aria-label="Choose emoji"
              onClick={() => setShowEmoji((v) => !v)}
            >
              <ChatIcon name="smile" />
            </button>

            <textarea
              ref={inputRef}
              className="mc-message-input"
              aria-label="Encrypted message"
              value={text}
              rows={1}
              maxLength={4000}
              disabled={!connected || busy}
              placeholder={
                connected ? "Message..." : "Connect encrypted chat first"
              }
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  handleSend(e);
                }
              }}
            />

            <button
              type="button"
              className="mc-icon-button"
              disabled={!connected || busy}
              title="Attachment"
              aria-label="Open attachments"
              onClick={() => setShowMedia((v) => !v)}
            >
              <ChatIcon name="clip" />
            </button>
          </div>

          {text.trim() ? (
            <button
              type="submit"
              className="mc-send-button"
              disabled={!connected || busy || !text.trim()}
              title="Send encrypted message"
              aria-label="Send encrypted message"
            >
              <ChatIcon name="send" size={22} />
            </button>
          ) : (
            <button
              type="button"
              className="mc-send-button"
              disabled={!connected || busy}
              title="Voice message"
              aria-label="Open voice recording"
              onClick={() => setShowMedia(true)}
            >
              <ChatIcon name="mic" size={23} />
            </button>
          )}
        </form>
      </div>
    </section>
  );
}
