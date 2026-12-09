import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./CallHistory.css";

const FILTERS = [["all", "All"], ["incoming", "Incoming"], ["outgoing", "Outgoing"], ["missed", "Missed"]];
const MEDIA_FILTERS = [["all", "All types"], ["voice", "Voice"], ["video", "Video"]];
const FINAL = new Set(["rejected", "missed", "busy", "cancelled", "completed", "failed"]);
const LABELS = { ringing: "Ringing", accepted: "In progress", rejected: "Declined", missed: "Missed call", busy: "Busy", cancelled: "Cancelled", completed: "Completed", failed: "Failed" };
const idOf = value => typeof value === "string" ? value : String(value?._id || value?.id || "");
const duration = value => {
  const seconds = Math.max(0, Math.floor(Number(value) || 0));
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds / 60) % 60, s = seconds % 60;
  return `${h ? `${h}:` : ""}${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
};
const dateLabel = value => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "Unknown time";
};
const readResponse = async response => {
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success) {
    if (response.status === 401) throw new Error("401: Please log in again.");
    if (response.status === 404 && !data) throw new Error("404: Call History API route not found. Check server/routes/callRoutes.js and restart the server.");
    throw new Error(`${response.status}: ${data?.message || "Invalid API response. Check the backend and API URL."}`);
  }
  return data;
};

// Keep a render error in this screen from crashing the entire chat.
export class CallHistoryBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { console.error("Call History render error:", error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return createPortal(<div className="mc-history-overlay"><section className="mc-history-panel" role="dialog" aria-label="Call history unavailable"><header className="mc-history-header"><h2>Calls</h2><button type="button" onClick={this.props.onClose}>Close</button></header><p role="alert" className="mc-history-fallback">Call History could not render. Open F12 Console to see the error. Close this screen and reopen it to retry.</p></section></div>, document.body);
  }
}

export default function CallHistory({ userId, authToken, apiUrl, socket, onClose, canCall, onCall }) {
  const [filter, setFilter] = useState("all");
  const [mediaType, setMediaType] = useState("all");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [deleteError, setDeleteError] = useState("");
  const [pending, setPending] = useState("");
  const [confirm, setConfirm] = useState(null);
  const [connState, setConnState] = useState(() => ({ socket, value: Boolean(socket?.connected) }));
  const connected = Boolean(socket) && (connState.socket === socket ? connState.value : Boolean(socket?.connected));
  const deletion = useRef(null);
  const closeRef = useRef(null);
  const dialogRef = useRef(null);
  const priorFocus = useRef(null);
  const refresh = () => { setPage(1); setRevision(v => v + 1); };
  const key = `${filter}:${mediaType}:${page}:${revision}`;
  const current = result?.key === key ? result : null;
  const loading = !current;
  const error = current?.error || "";
  const endpoint = `${apiUrl.replace(/\/$/, "")}/api/calls`;
  useEffect(() => {
    priorFocus.current = document.activeElement;
    closeRef.current?.focus();
    return () => { if (priorFocus.current?.isConnected) priorFocus.current.focus(); };
  }, []);
  useEffect(() => {
    if (!socket) return;
    const changed = () => refresh();
    const connect = () => { setConnState({ socket, value: true }); refresh(); };
    const disconnect = () => setConnState({ socket, value: false });
    socket.on("call_history_updated", changed);
    socket.on("call_history_deleted", changed);
    socket.on("connect", connect);
    socket.on("disconnect", disconnect);
    const visible = () => { if (!document.hidden) refresh(); };
    document.addEventListener("visibilitychange", visible);
    return () => {
      socket.off("call_history_updated", changed); socket.off("call_history_deleted", changed);
      socket.off("connect", connect); socket.off("disconnect", disconnect);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [socket]);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort("timeout"), 15000);
    let live = true;
    const load = async () => {
      try {
        if (!authToken) throw new Error("Please log in again");
        const data = await readResponse(await fetch(`${endpoint}/history?type=${filter}&callType=${mediaType}&page=${page}`, {
          headers: { Authorization: `Bearer ${authToken}` }, cache: "no-store", signal: controller.signal,
        }));
        if (!live) return;
        if (controller.signal.aborted) throw new Error("Request timed out");
        if (!Array.isArray(data.data)) throw new Error("Invalid history response");
        if (!data.data.length && page > 1) { setPage(Math.max(1, Math.min(page - 1, Number(data.totalPages) || 1))); return; }
        setResult({ key, rows: data.data, total: data.total, hasMore: !!data.hasMore, error: "" });
      } catch (e) {
        if (!live) return;
        setResult({
          key,
          rows: [],
          total: 0,
          hasMore: false,
          error: controller.signal.aborted ? "History request timed out. Try again." : (e instanceof TypeError ? "Cannot reach Call History API. Check that the server is running and the API URL is correct." : e.message),
        });
      } finally { clearTimeout(timeout); }
    };
    load();
    return () => { live = false; clearTimeout(timeout); controller.abort(); };
  }, [endpoint, authToken, userId, filter, mediaType, page, revision, key]);
  useEffect(() => () => { deletion.current?.abort(); deletion.current = null; }, [userId, authToken]);
  const deleteCall = async () => {
    const id = confirm?._id;
    if (!id || deletion.current) return;
    const controller = new AbortController();
    deletion.current = controller;
    const timeout = setTimeout(() => controller.abort("timeout"), 15000);
    setPending(id); setDeleteError("");
    try {
      await readResponse(await fetch(`${endpoint}/${encodeURIComponent(id)}`, { method: "DELETE",
        headers: { Authorization: `Bearer ${authToken}` }, cache: "no-store", signal: controller.signal }));
      if (deletion.current !== controller) return;
      setConfirm(null); refresh();
    } catch (e) {
      if (deletion.current === controller) setDeleteError(controller.signal.aborted ? "Delete timed out. Refresh to check." : e.message);
    } finally {
      clearTimeout(timeout);
      if (deletion.current === controller) { deletion.current = null; setPending(""); }
    }
  };
  const onKeyDown = event => {
    // The voice-call overlay has priority when it is visible.
    if (document.querySelector(".mc-call-overlay")) return;
    if (event.key === "Escape") { event.preventDefault(); if (confirm && !pending) setConfirm(null); else if (!pending) onClose(); }
    if (event.key === "Tab") {
      const nodes = [...dialogRef.current.querySelectorAll("button:not(:disabled), [tabindex='0']")];
      if (!nodes.length) return;
      if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes.at(-1).focus(); }
      else if (!event.shiftKey && document.activeElement === nodes.at(-1)) { event.preventDefault(); nodes[0].focus(); }
    }
  };
  return createPortal(
    <div className="mc-history-overlay" onKeyDown={onKeyDown}>
      <section className="mc-history-panel" role="dialog" aria-modal="true" aria-labelledby="mc-history-title" ref={dialogRef}>
        <header className="mc-history-header"><div><h2 id="mc-history-title">Calls</h2><small>Voice & video call history</small></div><button ref={closeRef} type="button" onClick={onClose} aria-label="Close call history">✕</button></header>
        <nav className="mc-history-filters" aria-label="Call filters">
          {FILTERS.map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value} disabled={!!pending} onClick={() => { setFilter(value); setPage(1); setConfirm(null); setDeleteError(""); }}>{label}</button>)}
        </nav>
        <nav className="mc-history-filters mc-history-media-filters" aria-label="Call media type">
          {MEDIA_FILTERS.map(([value, label]) => <button key={value} type="button" aria-pressed={mediaType === value} disabled={!!pending} onClick={() => { setMediaType(value); setPage(1); setConfirm(null); setDeleteError(""); }}>{label}</button>)}
        </nav>
        <div className="mc-history-summary"><span>{loading ? "Loading calls…" : error ? "History unavailable" : `${current.total ?? current.rows.length} calls`}</span><button type="button" disabled={!!pending} onClick={refresh}>Refresh</button></div>
        <div className="mc-history-list" aria-busy={loading}>
          {loading && <p role="status">Loading call history…</p>}
          {!loading && error && <p role="alert">{error} <button type="button" onClick={refresh}>Retry</button></p>}
          {!loading && !error && !current.rows.length && <p className="mc-history-empty">No {filter === "all" ? "" : `${filter} `}{mediaType === "all" ? "" : `${mediaType} `}calls yet.</p>}
          {!loading && !error && current.rows.map(call => {
            const outgoing = call.direction === "outgoing" || idOf(call.caller) === userId;
            const person = outgoing ? call.receiver : call.caller;
            const name = person?.name || "Unavailable contact";
            const missed = !outgoing && call.status === "missed";
            const final = FINAL.has(call.status);
            const callType = call.callType === "video" ? "video" : "voice";
            const typeLabel = callType === "video" ? "Video" : "Voice";
            return <article className="mc-history-row" key={call._id}>
              <span className="mc-history-avatar" aria-hidden="true">{name.charAt(0).toUpperCase()}</span>
              <div className="mc-history-details"><strong className={missed ? "mc-history-missed" : ""}>{name}</strong>
                <small className={missed ? "mc-history-missed" : ""}>{outgoing ? "↗ Outgoing" : "↙ Incoming"} · {typeLabel} · {LABELS[call.status] || "Unknown"}{call.status === "completed" ? ` · ${duration(call.duration)}` : ""}</small>
                <small>{dateLabel(call.startedAt || call.createdAt)}</small></div>
              <button type="button" title={`${typeLabel} call ${name}`} aria-label={`${typeLabel} call ${name}`} disabled={!final || !connected || !person?.name || !canCall(person) || !!pending} onClick={() => onCall(person, callType)}>{callType === "video" ? "📹" : "📞"}</button>
              <button type="button" title="Delete for me" aria-label={`Delete call with ${name} for me`} disabled={!final || !!pending} onClick={() => { setConfirm(call); setDeleteError(""); }}>🗑</button>
            </article>;
          })}
        </div>
        <footer className="mc-history-pages"><button type="button" disabled={page === 1 || loading || !!pending} onClick={() => setPage(v => v - 1)}>Previous</button><span>Page {page}</span><button type="button" disabled={loading || !current?.hasMore || !!pending} onClick={() => setPage(v => v + 1)}>Next</button></footer>
        {confirm && <div className="mc-history-confirm" role="group" aria-label="Confirm delete call"><strong>Delete this call from your history?</strong><small>The other person’s history will stay unchanged.</small>{deleteError && <p role="alert">{deleteError}</p>}<div><button type="button" disabled={!!pending} onClick={() => setConfirm(null)}>Cancel</button><button type="button" disabled={!!pending} className="mc-history-danger" onClick={deleteCall}>{pending ? "Deleting…" : "Delete for me"}</button></div></div>}
      </section>
    </div>, document.body);
}
