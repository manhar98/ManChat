import { useEffect, useState, useRef } from 'react';
import { adminUsersRequest } from '../security/adminUsers.mjs';

export default function AdminUsers({ api, accountId }) {
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const [result, setResult] = useState({ key: '', data: null, error: '' });
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState(null);
  const mutation = useRef(null);

  const reqKey = `${api}|${accountId}|${search}|${filter}|${page}|${revision}`;
  const data = result.key === reqKey ? result.data : null;
  const error = result.key === reqKey ? result.error : '';

  useEffect(() => () => mutation.current?.abort(), []);
  useEffect(() => {
    const c = new AbortController();
    adminUsersRequest({
      api,
      accountId,
      path: '?' + new URLSearchParams({ search, filter, page: String(page) }),
      signal: c.signal,
    })
      .then(d => {
        if (!c.signal.aborted) {
          if (!Array.isArray(d.users) || !Number.isSafeInteger(d.total) || d.total < 0) {
            throw Error('Invalid response');
          }
          setResult({ key: reqKey, data: d, error: '' });
        }
      })
      .catch(e => {
        if (!c.signal.aborted) setResult({ key: reqKey, data: null, error: e.message });
      });
    return () => c.abort();
  }, [api, accountId, search, filter, page, revision, reqKey]);

  async function change(u) {
    if (
      mutation.current ||
      !window.confirm(`${u.blocked ? 'Unblock' : 'Block'} this account?`)
    ) return;
    const c = new AbortController();
    mutation.current = c;
    setBusy(true);
    try {
      await adminUsersRequest({
        api,
        accountId,
        path: `/${encodeURIComponent(u.id)}/block`,
        method: 'PATCH',
        body: { blocked: !u.blocked },
        signal: c.signal,
      });
      if (!c.signal.aborted) {
        setDetail(null);
        refresh(v => v + 1);
      }
    } catch (e) {
      if (!c.signal.aborted) setResult({ key: reqKey, data: null, error: e.message });
    } finally {
      if (!c.signal.aborted) {
        setBusy(false);
        mutation.current = null;
      }
    }
  }

  return (
    <section className="mc-admin-users" aria-label="User management">
      <form
        onSubmit={e => {
          e.preventDefault();
          setDetail(null);
          setPage(1);
          setSearch(input);
          refresh(v => v + 1);
        }}
      >
        <label>
          Search name{' '}
          <input maxLength={80} value={input} onChange={e => setInput(e.target.value)} />
        </label>
        <button disabled={busy}>Search</button>
        <label>
          Filter{' '}
          <select
            disabled={busy}
            value={filter}
            onChange={e => {
              setDetail(null);
              setFilter(e.target.value);
              setPage(1);
            }}
          >
            {['all', 'online', 'offline', 'blocked'].map(v => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setDetail(null);
            refresh(v => v + 1);
          }}
        >
          Refresh
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">Loading users…</p>}
      {data && (
        <>
          <p>{data.total} accounts · Page {page}</p>
          {data.users.map(u => (
            <article key={u.id} className="mc-admin-panel">
              <strong>{u.name}</strong>
              <span>{u.blocked ? 'Blocked' : u.online ? 'Online flag' : 'Offline flag'} · {u.verified ? 'Verified' : 'Unverified'}</span>
              <div>
                <button type="button" onClick={() => setDetail(detail === u.id ? null : u.id)}>Details</button>{' '}
                <button type="button" disabled={busy || u.id === String(accountId)} onClick={() => change(u)}>
                  {u.blocked ? 'Unblock' : 'Block'}
                </button>
              </div>
              {detail === u.id && (
                <small>
                  Account ID: {u.id}<br />
                  Registered: {u.createdAt ? new Date(u.createdAt).toLocaleString() : 'Unknown'}<br />
                  Last seen: {u.lastSeen ? new Date(u.lastSeen).toLocaleString() : 'Unknown'}
                </small>
              )}
            </article>
          ))}
          <button disabled={busy || page === 1} onClick={() => { setDetail(null); setPage(v => v - 1); }}>Previous</button>{' '}
          <button disabled={busy || page * 20 >= data.total || page >= 1000} onClick={() => { setDetail(null); setPage(v => v + 1); }}>Next</button>
        </>
      )}
    </section>
  );
}
