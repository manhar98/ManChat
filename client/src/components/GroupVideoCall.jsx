import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { createGroupVideoSession } from "../utils/groupVideoSession.js";
import "./GroupVideoCall.css";

function VideoTile({
  stream,
  local,
  name,
  status,
  cameraEnabled = true,
  sharing = false,
  speakerId,
  onNotice,
}) {
  const ref = useRef(null),
    [blocked, setBlocked] = useState(false);
  const play = () => {
    const el = ref.current;
    if (!el) return;
    Promise.resolve()
      .then(() => el.play())
      .then(() => {
        if (ref.current === el && el.srcObject === stream) setBlocked(false);
      })
      .catch(() => {
        if (ref.current === el && el.srcObject === stream) setBlocked(true);
      });
  };
  useEffect(() => {
    const el = ref.current;
    if (!el || !stream) return;
    let alive = true;
    el.srcObject = stream;
    setBlocked(false);
    Promise.resolve()
      .then(() => el.play())
      .then(() => {
        if (alive) setBlocked(false);
      })
      .catch(() => {
        if (alive) setBlocked(true);
      });
    return () => {
      alive = false;
      el.pause();
      el.srcObject = null;
    };
  }, [stream]);
  const onNoticeRef = useRef(onNotice);
  useEffect(() => {
    onNoticeRef.current = onNotice;
  }, [onNotice]);
  useEffect(() => {
    const el = ref.current;
    if (!el || local || !stream || typeof el.setSinkId !== "function") return;
    el.setSinkId(speakerId || "").catch((e) =>
      onNoticeRef.current?.(e.message || "Speaker selection failed"),
    );
  }, [speakerId, stream, local]);
  return (
    <div className="mgvideo-tile">
      <div className="mgvideo-avatar" aria-hidden="true">
        {name.slice(0, 1).toUpperCase()}
      </div>
      {stream && (
        <video
          ref={ref}
          autoPlay
          playsInline
          muted={local}
          style={{
            opacity: cameraEnabled ? 1 : 0,
            transform: local && !sharing ? "scaleX(-1)" : undefined,
            objectFit: sharing ? "contain" : undefined,
          }}
        />
      )}
      <div className="mgvideo-tile-label">
        <strong>{name}</strong>
        <small>{status}</small>
      </div>
      {blocked && stream && (
        <button className="mgvideo-play" onClick={play}>
          Play media
        </button>
      )}
    </div>
  );
}
export default forwardRef(function GroupVideoCall(
  { socket, userId, apiUrl = "http://localhost:5000", authToken },
  ref,
) {
  const session = useRef(null),
    timer = useRef(null),
    [view, setView] = useState(null),
    [notice, setNotice] = useState(""),
    [local, setLocal] = useState(null),
    [streams, setStreams] = useState({}),
    [states, setStates] = useState({}),
    [query, setQuery] = useState(""),
    [now, setNow] = useState(Date.now),
    [confirm, setConfirm] = useState(null);
  const [settings, setSettings] = useState(false),
    [devices, setDevices] = useState([]),
    [speakerId, setSpeakerId] = useState("");
  const refreshDevices = async () => {
    try {
      setDevices(await navigator.mediaDevices.enumerateDevices());
    } catch (e) {
      setNotice(e.message || "Device list unavailable");
    }
  };
  const isActive = view?.phase === "active";
  useEffect(() => {
    if (!isActive) return;
    const media = navigator.mediaDevices;
    if (!media) return;
    let alive = true;
    const syncDevices = async () => {
      try {
        const list = await media.enumerateDevices();
        if (alive) setDevices(list);
      } catch (e) {
        if (alive) setNotice(e.message || "Device list unavailable");
      }
    };
    syncDevices();
    media.addEventListener?.("devicechange", syncDevices);
    return () => {
      alive = false;
      media.removeEventListener?.("devicechange", syncDevices);
    };
  }, [isActive]);
  useImperativeHandle(
    ref,
    () => ({
      open(group) {
        setQuery("");
        if (session.current) session.current.open(group);
        else setNotice("Connect to the server first");
      },
    }),
    [],
  );
  useEffect(() => {
    if (!socket || !userId || !authToken) return;
    let alive = true;
    const request = async (path, { method = "GET", body, signal } = {}) => {
      const res = await fetch(`${apiUrl.replace(/\/$/, "")}${path}`, {
        method,
        signal,
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${authToken}`,
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false)
        throw new Error(data.message || `Request failed (${res.status})`);
      return data;
    };
    const controller = createGroupVideoSession({
      socket,
      userId: String(userId),
      request,
      onView: (v) => {
        if (!alive) return;
        setView(v);
        if (v?.phase !== "active") {
          setSettings(false);
          setSpeakerId("");
          setDevices([]);
        }
        if (!v) setConfirm(null);
      },
      onNotice: (m) => {
        if (!alive) return;
        setNotice(m);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setNotice(""), 7000);
      },
      onLocalStream: (s) => {
        if (alive) setLocal(s);
      },
      onStream: (id, s) => {
        if (alive)
          setStreams((old) => {
            if (!id) return {};
            const next = { ...old };
            if (s) next[id] = s;
            else delete next[id];
            return next;
          });
      },
      onPeerState: (id, s) => {
        if (alive) setStates((old) => (id ? { ...old, [id]: s } : {}));
      },
    });
    session.current = controller;
    return () => {
      alive = false;
      controller.dispose();
      session.current = null;
      clearTimeout(timer.current);
      setView(null);
      setLocal(null);
      setStreams({});
      setStates({});
    };
  }, [socket, userId, apiUrl, authToken]);
  const connectedAt = view?.snapshot?.connectedAt;
  useEffect(() => {
    if (!connectedAt) return;
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [connectedAt]);
  if (typeof document === "undefined") return null;
  const action = (name, ...args) => session.current?.[name]?.(...args);
  const snap = view?.snapshot,
    phase = view?.phase,
    host = snap?.hostId === String(userId),
    active = phase === "active";
  const elapsed = connectedAt
    ? Math.max(0, Math.floor((now - new Date(connectedAt).getTime()) / 1000))
    : 0;
  const duration = Number.isFinite(elapsed)
    ? `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`
    : "00:00";
  const waiting = [
      "loading",
      "preparing",
      "starting",
      "accepting",
      "joining",
    ].includes(phase),
    locked = ["starting", "joining"].includes(phase);
  const members = (view?.members || []).filter((m) =>
    String(m.name || "")
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return createPortal(
    <>
      {notice && (
        <div className="mgvideo-notice" role="status">
          {notice}
          <button
            onClick={() => setNotice("")}
            aria-label="Dismiss notification"
          >
            ×
          </button>
        </div>
      )}
      {view && (
        <div className="mgvideo-overlay">
          <section
            className="mgvideo-panel"
            role="dialog"
            aria-label="Group video call"
            aria-modal="true"
          >
            <header>
              <div>
                <h2>{view.groupName}</h2>
                <p>
                  {active
                    ? connectedAt
                      ? duration
                      : "Connecting participants…"
                    : phase === "incoming"
                      ? "Incoming group video call"
                      : "Group video call"}
                </p>
              </div>
              {!active && !locked && (
                <button
                  onClick={() => action("close")}
                  aria-label="Close video call"
                >
                  ×
                </button>
              )}
            </header>
            {view.error && (
              <p role="alert" className="mgvideo-error">
                {view.error}
              </p>
            )}
            {phase === "select" && (
              <>
                <p>Select up to 3 members</p>
                {view.rejoinCall ? (
                  <button
                    className="mgvideo-green"
                    onClick={() => action("rejoin")}
                  >
                    Rejoin video call
                  </button>
                ) : (
                  <>
                    <input
                      aria-label="Search members"
                      placeholder="Search members"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                    <div className="mgvideo-members">
                      {members.map((m) => (
                        <label key={m.userId}>
                          <input
                            type="checkbox"
                            checked={view.selected.includes(m.userId)}
                            disabled={
                              !view.selected.includes(m.userId) &&
                              view.selected.length >= 3
                            }
                            onChange={() => action("toggle", m.userId)}
                          />
                          <span>{m.name || "Member"}</span>
                        </label>
                      ))}
                      {!members.length && <p>No eligible members found.</p>}
                    </div>
                    <button
                      className="mgvideo-green"
                      disabled={!view.selected.length}
                      onClick={() => action("start")}
                    >
                      Start video call ({view.selected.length}/3)
                    </button>
                  </>
                )}
              </>
            )}
            {waiting && (
              <p role="status">
                {phase === "loading"
                  ? "Loading members…"
                  : phase === "preparing" || phase === "accepting"
                    ? "Allow camera and microphone access…"
                    : "Connecting call…"}
              </p>
            )}
            {(active || phase === "incoming") && (
              <div
                className="mgvideo-grid"
                data-count={snap?.participants?.length || 0}
              >
                {(snap?.participants || []).map((p, i) => {
                  const own = p.user === String(userId);
                  const stream = own ? local : streams[p.user];
                  return (
                    <VideoTile
                      key={p.user}
                      local={own}
                      stream={p.status === "joined" ? stream : null}
                      name={
                        own ? "You" : view.names[p.user] || `Member ${i + 1}`
                      }
                      status={
                        p.status === "joined"
                          ? own && view.sharing
                            ? "Sharing screen"
                            : own && view.muted
                              ? "Muted"
                              : typeof states[p.user] === "string"
                                ? states[p.user]
                                : "Joined"
                          : p.status
                      }
                      sharing={own && view.sharing}
                      cameraEnabled={!own || view.cameraEnabled || view.sharing}
                      speakerId={speakerId}
                      onNotice={setNotice}
                    />
                  );
                })}
              </div>
            )}
            {phase === "incoming" && (
              <div className="mgvideo-controls">
                <button className="mgvideo-red" onClick={() => action("close")}>
                  Decline
                </button>
                <button
                  className="mgvideo-green"
                  onClick={() => action("accept")}
                >
                  Accept video
                </button>
              </div>
            )}
            {active && (
              <div className="mgvideo-controls">
                <button
                  onClick={() => {
                    setSettings((v) => !v);
                    refreshDevices();
                  }}
                >
                  Devices
                </button>
                <button
                  disabled={view.deviceBusy || view.sharing}
                  aria-pressed={!view.cameraEnabled}
                  onClick={() => action("camera")}
                >
                  {view.cameraEnabled ? "Camera off" : "Camera on"}
                </button>
                <button
                  aria-pressed={view.muted}
                  onClick={() => action("mute")}
                >
                  {view.muted ? "Unmute" : "Mute"}
                </button>
                <button
                  disabled={
                    view.deviceBusy ||
                    !view.meshReady ||
                    (!view.sharing && !view.shareSupported)
                  }
                  aria-pressed={view.sharing}
                  onClick={() =>
                    action(view.sharing ? "stopShare" : "startShare")
                  }
                >
                  {view.sharing ? "Stop sharing" : "Share screen"}
                </button>
                <button className="mgvideo-red" onClick={() => action("leave")}>
                  Leave
                </button>
                {host && (
                  <button
                    className="mgvideo-red"
                    onClick={() => setConfirm(snap.callId)}
                  >
                    End for everyone
                  </button>
                )}
              </div>
            )}
            {active && settings && (
              <div className="mgvideo-devices">
                <h3>Call settings</h3>
                {[
                  ["video", "videoinput", "Camera"],
                  ["audio", "audioinput", "Microphone"],
                ].map(([kind, type, label]) => (
                  <label key={kind}>
                    {label}
                    <select
                      disabled={
                        view.deviceBusy || (kind === "video" && view.sharing)
                      }
                      value={
                        local
                          ?.getTracks()
                          .find((t) => t.kind === kind)
                          ?.getSettings?.().deviceId || ""
                      }
                      onChange={(e) =>
                        action("switchDevice", kind, e.target.value)
                      }
                    >
                      <option value="">Default {label}</option>
                      {devices
                        .filter((d) => d.kind === type && d.deviceId)
                        .map((d, i) => (
                          <option key={d.deviceId} value={d.deviceId}>
                            {d.label || `${label} ${i + 1}`}
                          </option>
                        ))}
                    </select>
                  </label>
                ))}
                <label>
                  Speaker
                  <select
                    value={speakerId}
                    disabled={
                      typeof HTMLMediaElement === "undefined" ||
                      !HTMLMediaElement.prototype.setSinkId
                    }
                    onChange={(e) => setSpeakerId(e.target.value)}
                  >
                    <option value="">System default</option>
                    {devices
                      .filter(
                        (d) =>
                          d.kind === "audiooutput" &&
                          d.deviceId &&
                          d.deviceId !== "default",
                      )
                      .map((d, i) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || `Speaker ${i + 1}`}
                        </option>
                      ))}
                  </select>
                </label>
                <button onClick={refreshDevices}>Refresh devices</button>
                {view.deviceBusy && <p role="status">Switching device…</p>}
              </div>
            )}
            {active && host && confirm === snap.callId && (
              <div className="mgvideo-confirm">
                <p>End the call for everyone?</p>
                <button onClick={() => setConfirm(null)}>Cancel</button>
                <button
                  className="mgvideo-red"
                  onClick={() => {
                    setConfirm(null);
                    action("end");
                  }}
                >
                  End call
                </button>
              </div>
            )}
          </section>
        </div>
      )}
    </>,
    document.body,
  );
});
