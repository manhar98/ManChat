import { useEffect, useState, useRef } from 'react';
import { adminGroupsRequest } from '../security/adminGroups.mjs';

export default function AdminGroups({ api, accountId }) {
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
    adminGroupsRequest({
      api,
      accountId,
      path: '?' + new URLSearchParams({ search, filter, page: String(page) }),
      signal: c.signal,
    })
      .then(d => {
        if (!c.signal.aborted) {
          if (!Array.isArray(d.groups) || !Number.isSafeInteger(d.total) || d.total < 0) {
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

  async function deactivate(g) {
    if (
      mutation.current ||
      !g.active ||
      !window.confirm('Deactivate this group for everyone? This cannot be undone in this dashboard. Existing calls may continue.')
    ) return;
    const c = new AbortController();
    mutation.current = c;
    setBusy(true);
    try {
      await adminGroupsRequest({
        api,
        accountId,
        path: `/${encodeURIComponent(g.id)}/deactivate`,
        method: 'PATCH',
        body: { confirm: true },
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
    <section className="mc-admin-groups mc-admin-users" aria-label="Group management">
      <form
        onSubmit={e => {
          e.preventDefault();
          if (busy) return;
          setDetail(null);
          setPage(1);
          setSearch(input);
          refresh(v => v + 1);
        }}
      >
        <label>
          Search group name{' '}
          <input disabled={busy} maxLength={80} value={input} onChange={e => setInput(e.target.value)} />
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
            {['all', 'active', 'inactive'].map(v => (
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
      {!data && !error && <p role="status">Loading groups…</p>}
      {data && (
        <>
          <p>{data.total} groups · Page {page}</p>
          {data.groups.length === 0 && <p>No groups found.</p>}
          {data.groups.map(g => (
            <article key={g.id} className="mc-admin-panel">
              <strong>{g.name}</strong>
              <span>{g.active ? 'Active' : 'Inactive'} · {g.memberCount} members · {g.adminCount} admins</span>
              <div>
                <button type="button" onClick={() => setDetail(detail === g.id ? null : g.id)}>Details</button>{' '}
                <button type="button" disabled={busy || !g.active} onClick={() => deactivate(g)}>Deactivate</button>
              </div>
              {detail === g.id && (
                <small>
                  Group ID: {g.id}<br />
                  Creator ID: {g.creatorId}<br />
                  Created: {g.createdAt ? new Date(g.createdAt).toLocaleString() : 'Unknown'}<br />
                  Updated: {g.updatedAt ? new Date(g.updatedAt).toLocaleString() : 'Unknown'}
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
