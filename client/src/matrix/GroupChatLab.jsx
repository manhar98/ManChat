/* eslint-disable react-refresh/only-export-components */
import DeviceSecurityPanel from './DeviceSecurityPanel.jsx';
import { useState, useRef, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { openDevice, revokeDevice, SESSION_KEY } from './groupDevice.mjs';
import { createGroup, sendGroupText, removeCharlie, groupHistory, OWNER, assertGroup } from './groupChat.mjs';
import { groupAttachmentRows, sendGroupFile, downloadGroupFile } from './groupAttachments.mjs';

function Lab() {
  const [user, U] = useState('alice');
  const [password, P] = useState('');
  const [identity, I] = useState('');
  const [client, setClient] = useState(null);
  const [room, R] = useState('');
  const [three, H] = useState(true);
  const [status, S] = useState('Disconnected');
  const [busy, B] = useState(false);
  const [sync, Y] = useState('');
  const [invites, V] = useState([]);
  const [messages, M] = useState([]);
  const [files, F] = useState([]);
  const [text, T] = useState('');
  const [chosen, C] = useState(null);
  const [members, N] = useState([]);
  const [halted, setHalted] = useState(false);
  const active = useRef(null);
  const release = useRef(null);
  const current = useRef('');
  const halt = useRef(false);
  const running = useRef(false);

  useEffect(() => {
    current.current = room;
    const t = setTimeout(() => {
      M([]);
      F([]);
      N([]);
    }, 0);
    return () => clearTimeout(t);
  }, [room]);

  useEffect(() => {
    const timer = setInterval(() => {
      const c = active.current;
      if (!c) return;
      try {
        Y(c.getSyncState() || 'Waiting');
        V(c.getRooms().filter(r => r.getMyMembership() === 'invite').map(r => r.roomId));
        const r = c.getRoom(current.current);
        N(r?.getJoinedMembers().map(m => m.userId) || []);
        M(groupHistory(r));
        F(groupAttachmentRows(r, c.getUserId()).map(row => ({ id: row.id, sender: row.sender, name: row.name, size: row.size })));
      } catch {
        M([]);
        F([]);
        N([]);
      }
    }, 1000);
    return () => {
      clearInterval(timer);
      active.current?.stopClient();
      release.current?.();
    };
  }, []);

  async function run(fn) {
    if (running.current) return;
    running.current = true;
    B(true);
    try {
      await fn();
    } catch {
      S('Operation failed. Check sync, roster, permissions and encryption. No plaintext retry.');
    } finally {
      running.current = false;
      B(false);
    }
  }

  function connect(resume) {
    return run(async () => {
      if (!navigator.locks) throw Error('Web Locks required');
      await new Promise((resolve, reject) =>
        navigator.locks.request('manchat-matrix-device-lab', { ifAvailable: true }, async lock => {
          if (!lock) {
            reject(Error('Another lab active'));
            return;
          }
          await new Promise(r => {
            release.current = r;
            resolve();
          });
        }).catch(reject),
      );
      try {
        const { createClient } = await import('matrix-js-sdk');
        const d = await openDevice({ createClient, storage: sessionStorage, username: user, password, resume });
        active.current = d.client;
        setClient(d.client);
        I(d.userId);
        halt.current = false;
        setHalted(false);
        S('Connected. Peer devices NOT verified.');
      } catch (e) {
        release.current?.();
        release.current = null;
        throw e;
      } finally {
        P('');
      }
    });
  }

  function send(fn) {
    return run(async () => {
      if (halt.current) throw Error('Sending stopped');
      try {
        await fn();
        S('Encrypted wire event confirmed.');
      } catch {
        halt.current = true;
        setHalted(true);
        S('Send/check failed. Sending stopped until reload; inspect before retrying.');
      }
    });
  }

  return (
    <main style={{ maxWidth: 740, margin: '24px auto', padding: 20, fontFamily: 'system-ui' }}>
      <h1>ManChat encrypted group lab</h1>
      <p>Local disposable test accounts only. Not a verified production chat.</p>
      <p role="status">{status}</p>
      {!identity ? (
        <section>
          <label>
            Account{' '}
            <select value={user} onChange={e => U(e.target.value)} disabled={busy}>
              <option>alice</option>
              <option>bob</option>
              <option>charlie</option>
            </select>
          </label>
          <p>
            <input aria-label="Test password" type="password" value={password} onChange={e => P(e.target.value)} disabled={busy} />
          </p>
          <button disabled={busy || !password || !!sessionStorage.getItem(SESSION_KEY)} onClick={() => connect(false)}>
            Create group device
          </button>{' '}
          <button disabled={busy || !sessionStorage.getItem(SESSION_KEY)} onClick={() => connect(true)}>
            Resume group device
          </button>
        </section>
      ) : (
        <section>
          <p>{identity} · Sync: {sync}</p>
          <label>
            <input type="checkbox" checked={three} disabled={busy} onChange={e => H(e.target.checked)} /> Expect Charlie in roster (otherwise Alice + Bob)
          </label>
          <p>
            {identity === OWNER && (
              <>
                <button
                  disabled={busy || sync !== 'SYNCING'}
                  onClick={() => run(async () => {
                    const r = await createGroup(client, three);
                    R(r.room_id);
                    S('Group created. Wait for all expected members to join.');
                  })}
                >
                  Create encrypted group
                </button>{' '}
                <button
                  disabled={busy || !three || !room}
                  onClick={() => run(async () => {
                    await removeCharlie(client, room);
                    H(false);
                    S('Removal requested. Bob must select two-member roster; wait for sync.');
                  })}
                >
                  Remove Charlie
                </button>
              </>
            )}
          </p>
          {invites.map(id => (
            <p key={id}>
              <button
                disabled={busy}
                onClick={() => run(async () => {
                  await client.joinRoom(id);
                  R(id);
                  S('Joined invitation; wait for sync.');
                })}
              >
                Join {id}
              </button>
            </p>
          ))}
          <label>
            Room ID <input value={room} disabled={busy} onChange={e => R(e.target.value)} />
          </label>
          <p>Joined members: {members.join(', ')}</p>
          <button
            disabled={busy || !room}
            onClick={() => run(async () => {
              await assertGroup(client, room, identity, three);
              S('Expected roster and encryption ready.');
            })}
          >
            Check group readiness
          </button>
          <div style={{ border: '1px solid #999', padding: 12, maxHeight: 320, overflow: 'auto' }}>
            {messages.map(m => (
              <p key={m.id}>{m.sender}: {m.text}</p>
            ))}
          </div>
          <form
            onSubmit={e => {
              e.preventDefault();
              send(async () => {
                await sendGroupText(client, room, identity, three, text);
                T('');
              });
            }}
          >
            <input aria-label="Message" value={text} onChange={e => T(e.target.value)} maxLength={4000} />
            <button disabled={busy || halted || !room || !text.trim() || sync !== 'SYNCING'}>Send encrypted</button>
          </form>
          <h2>Encrypted test attachments</h2>
          <input type="file" onChange={e => C(e.target.files?.[0] || null)} disabled={busy} />
          <button
            disabled={busy || halted || !room || !chosen || sync !== 'SYNCING'}
            onClick={() => send(async () => {
              await sendGroupFile(client, room, identity, three, chosen);
              C(null);
            })}
          >
            Encrypt and send file
          </button>
          {files.map(f => (
            <p key={f.id}>
              {f.sender}: {f.name}{' '}
              <button
                disabled={busy}
                onClick={() => run(async () => {
                  const r = await downloadGroupFile(client, room, identity, three, f.id);
                  const url = URL.createObjectURL(new Blob([r.data], { type: 'application/octet-stream' }));
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = r.name;
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 30000);
                  S('Integrity verified; file downloaded.');
                })}
              >
                Verify and download
              </button>
            </p>
          ))}
          <p>
            <button
              disabled={busy}
              onClick={() => run(async () => {
                await revokeDevice(client, sessionStorage);
                active.current = null;
                setClient(null);
                release.current?.();
                release.current = null;
                I('');
                R('');
                M([]);
                F([]);
                N([]);
                S('Group test device revoked.');
              })}
            >
              Revoke group device
            </button>
          </p>
        </section>
      )}
      {identity && client && <DeviceSecurityPanel key={identity} client={client} />}
    </main>
  );
}

createRoot(document.getElementById('root')).render(<Lab />);
