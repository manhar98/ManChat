import { useEffect, useState, useRef } from 'react';
import { reportRequest } from '../security/adminReports.mjs';

export default function AdminReports({ api, accountId }) {
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState({ key: '', data: null, error: '' });
  const [rev, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const mutation = useRef(null);

  const reqKey = `${api}|${accountId}|${status}|${page}|${rev}`;
  const data = result.key === reqKey ? result.data : null;
  const error = result.key === reqKey ? result.error : '';

  useEffect(() => () => mutation.current?.abort(), []);
  useEffect(() => {
    const c = new AbortController();
    reportRequest({
      api,
      accountId,
      admin: true,
      path: '?' + new URLSearchParams({ status, page: String(page) }),
      signal: c.signal,
    })
      .then(d => {
        if (!c.signal.aborted) setResult({ key: reqKey, data: d, error: '' });
      })
      .catch(e => {
        if (!c.signal.aborted) setResult({ key: reqKey, data: null, error: e.message });
      });
    return () => c.abort();
  }, [api, accountId, status, page, rev, reqKey]);

  async function change(r, next) {
    if (
      mutation.current ||
      !window.confirm(`Mark report ${next}? This does not block the account or deactivate the group.`)
    ) return;
    const c = new AbortController();
    mutation.current = c;
    setBusy(true);
    try {
      await reportRequest({
        api,
        accountId,
        admin: true,
        path: `/${encodeURIComponent(r.id)}`,
        body: { status: next },
        signal: c.signal,
      });
      if (!c.signal.aborted) refresh(x => x + 1);
    } catch (e) {
      if (!c.signal.aborted) setResult({ key: reqKey, data: null, error: e.message });
    } finally {
      if (!c.signal.aborted) {
        mutation.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <section className="mc-admin-users">
      <label>
        Status{' '}
        <select disabled={busy} value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
          {['all', 'pending', 'reviewed', 'dismissed', 'resolved'].map(s => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <button disabled={busy} onClick={() => refresh(x => x + 1)}>Refresh</button>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p>Loading reports…</p>}
      {data && (
        <>
          <p>{data.total} reports</p>
          {data.reports.map(r => (
            <article className="mc-admin-panel" key={r.id}>
              <strong>{r.kind} · {r.reason}</strong>
              <p>Target ID: {r.target}</p>
              <p>{r.status} · {new Date(r.createdAt).toLocaleString()}</p>
              {(r.status === 'pending' || r.status === 'reviewed') && (
                <div>
                  {(r.status === 'pending' ? ['reviewed', 'dismissed', 'resolved'] : ['dismissed', 'resolved']).map(s => (
                    <button key={s} disabled={busy} onClick={() => change(r, s)}>{s}</button>
                  ))}
                </div>
              )}
            </article>
          ))}
          <button disabled={busy || page === 1} onClick={() => setPage(x => x - 1)}>Previous</button>
          <button disabled={busy || page * 20 >= data.total || page >= 1000} onClick={() => setPage(x => x + 1)}>Next</button>
        </>
      )}
    </section>
  );
}
