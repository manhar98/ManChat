import { useEffect, useMemo, useRef, useState } from "react";

const idOf = value => String(typeof value === "object" && value ? value._id || value.id || "" : value || "");
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const Highlight = ({ text, query }) => {
  const value = String(text || "");
  const term = String(query || "").trim();
  if (!term) return value;
  const parts = value.split(new RegExp(`(${escapeRegex(term)})`, "gi"));
  return parts.map((part, index) => index % 2 ? <mark key={index} className="chat-search-mark">{part}</mark> : part);
};
const dateBoundary = (value, nextDay = false) => {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (nextDay) date.setDate(date.getDate() + 1);
  return date.toISOString();
};
const displayDate = value => value ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "";

const ChatSearch = ({ partnerId, currentUserId, partnerName, authToken, apiUrl,
  messages, messagesLoading, revision, onKeyword, onClose, onJump }) => {
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [contextId, setContextId] = useState("");
  const contextTarget = useRef(null);
  const latestId = idOf(messages[messages.length - 1]?._id);
  const term = query.trim();
  const hasFilters = Boolean(term || from || to);
  const searchKey = `${term}|${from}|${to}|${page}|${partnerId}|${authToken}|${apiUrl}|${revision}|${retry}|${latestId}`;
  const [searchState, setSearchState] = useState({ key: "", results: [], total: 0, hasMore: false, error: "" });
  const contextKey = `${contextId}|${partnerId}|${authToken}|${apiUrl}|${revision}|${retry}`;
  const [contextState, setContextState] = useState({ key: "", items: [], error: "" });
  const invalidDates = Boolean(from && to && from > to);
  const canSearch = hasFilters && !invalidDates && Boolean(authToken);
  const loading = canSearch && searchState.key !== searchKey;
  const error = hasFilters ? (invalidDates ? "End date must be on or after start date." : !authToken ? "Please log in again." : (searchState.key === searchKey ? searchState.error : "")) : "";
  const results = canSearch && searchState.key === searchKey ? searchState.results : [];
  const total = canSearch && searchState.key === searchKey ? searchState.total : 0;
  const hasMore = canSearch && searchState.key === searchKey ? searchState.hasMore : false;
  const contextLoading = Boolean(contextId) && contextState.key !== contextKey;
  const contextError = contextId && contextState.key === contextKey ? contextState.error : "";
  const context = useMemo(() => (contextId && contextState.key === contextKey ? contextState.items : []), [contextId, contextKey, contextState]);
  const changeFilter = setter => event => {
    setter(event.target.value);
    setPage(1);
    setContextId("");
  };

  useEffect(() => { onKeyword(term); }, [term, onKeyword]);
  useEffect(() => {
    if (!canSearch) return;
    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: term, page: String(page) });
        if (from) params.set("from", dateBoundary(from));
        if (to) params.set("to", dateBoundary(to, true));
        const response = await fetch(`${apiUrl}/api/messages/search/${encodeURIComponent(partnerId)}?${params}`, {
          headers: { Authorization: `Bearer ${authToken}` }, signal: controller.signal, cache: "no-store",
        });
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.data)) throw new Error(data.message || "Search failed");
        if (!active) return;
        if (page > 1 && data.data.length === 0) { setPage(Math.max(1, Number(data.totalPages) || 1)); return; }
        setSearchState({ key: searchKey, results: data.data, total: Number(data.total) || 0, hasMore: Boolean(data.hasMore), error: "" });
      } catch (err) {
        if (active) setSearchState({ key: searchKey, results: [], total: 0, hasMore: false, error: err.message || "Search failed" });
      }
    }, 300);
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [canSearch, searchKey, term, from, to, page, partnerId, authToken, apiUrl]);

  useEffect(() => {
    if (!contextId) return;
    let active = true;
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch(`${apiUrl}/api/messages/search/${encodeURIComponent(partnerId)}/context/${encodeURIComponent(contextId)}`, {
          headers: { Authorization: `Bearer ${authToken}` }, signal: controller.signal, cache: "no-store",
        });
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.data)) throw new Error(data.message || "Could not load original context");
        if (active) setContextState({ key: contextKey, items: data.data, error: "" });
      } catch (err) {
        if (active) setContextState({ key: contextKey, items: [], error: err.message || "Could not load original context" });
      }
    })();
    return () => { active = false; controller.abort(); };
  }, [contextId, contextKey, partnerId, authToken, apiUrl]);
  useEffect(() => {
    if (!contextTarget.current) return;
    const el = contextTarget.current;
    const list = el.closest(".chat-search-context-list");
    if (list) list.scrollTop += el.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientHeight / 3;
  }, [context]);
  useEffect(() => {
    const key = event => { if (event.key === "Escape" && event.target.closest?.(".chat-search-panel")) onClose(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  const openResult = item => {
    const id = idOf(item._id);
    if (!messagesLoading && messages.some(message => idOf(message._id) === id && !message.isDeletedForEveryone)) {
      setContextId(""); onJump(id);
    } else setContextId(id);
  };
  const content = item => <>
    <strong>{idOf(item.sender) === currentUserId ? "You" : partnerName || "Contact"}</strong>
    <span className="chat-search-result-text"><Highlight text={item.text} query={term} /></span>
    {item.attachment?.fileName && <span className="chat-search-file">📎 <Highlight text={item.attachment.fileName} query={term} /></span>}
    <small>{displayDate(item.createdAt)}{item.isEdited ? " · Edited" : ""}</small>
  </>;
  return <section className="chat-search-panel" aria-label="Search current chat">
    <div className="chat-search-controls">
      <input type="search" aria-label="Search messages or filenames" placeholder="Search messages or filenames…" maxLength={100} value={query} onChange={changeFilter(setQuery)} autoFocus />
      <button type="button" onClick={onClose} aria-label="Close chat search">✕</button>
    </div>
    <div className="chat-search-dates">
      <label>From <input type="date" value={from} onChange={changeFilter(setFrom)} /></label>
      <label>To <input type="date" value={to} onChange={changeFilter(setTo)} /></label>
      <button type="button" onClick={() => { setQuery(""); setFrom(""); setTo(""); setPage(1); setContextId(""); }}>Clear</button>
    </div>
    {!hasFilters && <small>Enter a keyword or select a date range.</small>}
    {loading && <small role="status">Searching…</small>}
    {error && <div role="alert">{error} <button type="button" onClick={() => setRetry(n => n + 1)}>Retry</button></div>}
    {!loading && !error && hasFilters && <div className="chat-search-pagination">
      <small>{total} matching message{total === 1 ? "" : "s"} · Page {page}</small>
      <button type="button" disabled={page <= 1} onClick={() => { setContextId(""); setPage(p => p - 1); }}>Previous</button>
      <button type="button" disabled={!hasMore} onClick={() => { setContextId(""); setPage(p => p + 1); }}>Next</button>
    </div>}
    {!loading && !error && hasFilters && !results.length && <small>No matching messages.</small>}
    {!loading && !error && results.length > 0 && <div className="chat-search-results">
      {results.map(item => <button type="button" key={idOf(item._id)} className="chat-search-result" onClick={() => openResult(item)}>{content(item)}<span className="chat-search-open">Open original ↗</span></button>)}
    </div>}
    {contextId && <section className="chat-search-context" aria-label="Original message context">
      <div className="chat-search-pagination"><strong>Original message context</strong><button type="button" onClick={() => setContextId("")}>Close</button></div>
      <small>Read-only history preview</small>
      {contextLoading && <small role="status">Loading history…</small>}
      {contextError && <div role="alert">{contextError} <button type="button" onClick={() => setRetry(n => n + 1)}>Retry</button></div>}
      {!contextLoading && !contextError && <div className="chat-search-context-list">
        {context.map(item => <div key={idOf(item._id)} ref={idOf(item._id) === contextId ? contextTarget : null}
          className={`chat-search-result${idOf(item._id) === contextId ? " chat-search-target" : ""}`}>{content(item)}</div>)}
      </div>}
    </section>}
  </section>;
};
ChatSearch.Highlight = Highlight;
export default ChatSearch;
