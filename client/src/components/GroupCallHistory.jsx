import { useEffect, useRef, useState } from "react";
import {
  fetchHistory,
  filterHistory,
  formatDuration,
  mergeHistory,
} from "../utils/groupCallHistory.mjs";
import "./GroupCallHistory.css";
const API = import.meta.env.VITE_API_URL || "http://localhost:5000";
const token = () => localStorage.getItem("token");
export default function GroupCallHistory({ groupId, userId, onClose }) {
  const [rows, setRows] = useState([]),
    [filter, setFilter] = useState("All"),
    [page, setPage] = useState(1),
    [more, setMore] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0);
  const generation = useRef(0);
  useEffect(() => {
    const controller = new AbortController(),
      n = ++generation.current,
      auth = token();
    const current = () =>
      !controller.signal.aborted &&
      generation.current === n &&
      token() === auth;
    fetchHistory({
      api: API,
      groupId,
      userId,
      token: auth,
      page,
      signal: controller.signal,
    })
      .then((result) => {
        if (!current()) return;
        setRows((old) =>
          page === 1 ? result.rows : mergeHistory(old, result.rows),
        );
        setMore(result.hasMore);
        setError("");
      })
      .catch((e) => {
        if (current()) {
          setRows([]);
          setMore(false);
          setError(e.message);
        }
      })
      .finally(() => {
        if (current()) setLoading(false);
      });
    return () => controller.abort();
  }, [groupId, userId, page, refresh]);
  const visible = filterHistory(rows, filter);
  function reload() {
    setRows([]);
    setLoading(true);
    setError("");
    setPage(1);
    setRefresh((n) => n + 1);
  }
  return (
    <section className="gch-panel" aria-label="Group call history">
      <header>
        <strong>Group call history</strong>
        <button type="button" onClick={reload}>
          Refresh
        </button>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </header>
      <div className="gch-filters">
        {["All", "Missed", "Incoming", "Outgoing"].map((f) => (
          <button
            type="button"
            key={f}
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
          >
            {f}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {loading && <p role="status">Loading calls…</p>}
      {!loading && !error && !visible.length && (
        <p>No matching calls on loaded pages.</p>
      )}
      <div className="gch-list">
        {visible.map((row) => (
          <article
            key={row.id}
            className={row.status === "Missed" ? "gch-missed" : ""}
          >
            <strong>
              {row.direction} group call · {row.status}
            </strong>
            <small>
              {row.startedAt ? new Date(row.startedAt).toLocaleString() : ""} ·{" "}
              {row.participants} invited/host
            </small>
            <small>
              {row.connected
                ? "Group duration: " + formatDuration(row.seconds)
                : "You did not connect"}
            </small>
          </article>
        ))}
      </div>
      {more && (
        <button
          type="button"
          disabled={loading}
          onClick={() => {
            setLoading(true);
            setPage((p) => p + 1);
          }}
        >
          Load older calls
        </button>
      )}
    </section>
  );
}
