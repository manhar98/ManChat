import { useEffect, useState, useRef } from 'react';
import { auditRequest } from '../security/adminAudit.mjs';

const actions = [
  'all',
  'user.block',
  'user.unblock',
  'group.deactivate',
  'report.reviewed',
  'report.resolved',
  'report.dismissed',
  'admin.verify',
];

export default function AdminSecurity({ api, accountId, settings = false }) {
  const [action, setAction] = useState('all');
  const [page, setPage] = useState(1);
  const [rev, refresh] = useState(0);
  const [result, setResult] = useState({ key: '', data: null, error: '' });
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(null);

  const reqKey = `${api}|${accountId}|${page}|${action}|${rev}`;
  const data = result.key === reqKey ? result.data : null;
  const error = result.key === reqKey ? result.error : '';

  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (settings) return;
    const c = new AbortController();
    auditRequest({ api, accountId, page, action, signal: c.signal })
      .then(d => {
        if (!c.signal.aborted) setResult({ key: reqKey, data: d, error: '' });
      })
      .catch(e => {
        if (!c.signal.aborted) setResult({ key: reqKey, data: null, error: e.message });
      });
    return () => c.abort();
  }, [api, accountId, page, action, rev, settings, reqKey]);

  async function verify() {
    if (pending.current) return;
    const c = new AbortController();
    pending.current = c;
    setBusy(true);
    setStatus('');
    try {
      await auditRequest({ api, accountId, verify: true, signal: c.signal });
      if (!c.signal.aborted) setStatus('Admin access verified and recorded.');
    } catch (e) {
      if (!c.signal.aborted) setStatus(e.message);
    } finally {
      if (!c.signal.aborted) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  if (settings) {
    return (
      <section className="mc-admin-panel">
        <h4>Session security</h4>
        <p>Account ID: {accountId}</p>
        <p>Admin permission is checked on every protected request. Role changes require the server terminal.</p>
        <button type="button" disabled={busy} onClick={verify}>Verify and record access</button>
        <p role="status">{status}</p>
        <p>Audit records contain action metadata only. Passwords, tokens and private messages are not collected.</p>
      </section>
    );
  }

  return (
    <section className="mc-admin-users">
      <label>
        Action{' '}
        <select value={action} onChange={e => { setAction(e.target.value); setPage(1); }}>
          {actions.map(a => (
            <option key={a}>{a}</option>
          ))}
        </select>
      </label>
      <button type="button" onClick={() => refresh(x => x + 1)}>Refresh logs</button>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p>Loading logs…</p>}
      {data && (
        <>
          <p>{data.total} events</p>
          {data.events.map(e => (
            <article className="mc-admin-panel" key={e.id}>
              <strong>{e.action}</strong>
              <p>Admin ID: {e.actor}</p>
              <p>Target ID: {e.target}</p>
              <p>{new Date(e.createdAt).toLocaleString()}</p>
            </article>
          ))}
          <button disabled={page === 1} onClick={() => setPage(x => x - 1)}>Previous</button>
          <button disabled={page * 20 >= data.total || page >= 1000} onClick={() => setPage(x => x + 1)}>Next</button>
        </>
      )}
    </section>
  );
}
