/* eslint-disable react-refresh/only-export-components */
import DeviceSecurityPanel from './DeviceSecurityPanel.jsx';
import { useState, useRef, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { openDevice, revokeDevice, SESSION_KEY } from './deviceSession.mjs';
import { createPrivateRoom, sendText, peerFor } from './personalChat.mjs';
import { readHistory, searchHistory, loadOlder } from './history.mjs';
import { attachmentRows, sendFile, downloadFile } from './attachments.mjs';

function Lab() {
  const [files, F] = useState([]);
  const [chosen, C] = useState(null);
  const [query, Q] = useState('');
  const [sync, Y] = useState('');
  const [user, U] = useState('alice');
  const [password, P] = useState('');
  const [identity, I] = useState(null);
  const [client, setClient] = useState(null);
  const [room, R] = useState('');
  const [text, T] = useState('');
  const [status, S] = useState('Disconnected');
  const [busy, B] = useState(false);
  const [messages, M] = useState([]);
  const [invites, V] = useState([]);
  const [wire, W] = useState('');
  const [halted, setHalted] = useState(false);
  const active = useRef(null);
  const release = useRef(null);
  const halt = useRef(false);
  const currentRoom = useRef('');

  useEffect(() => {
    currentRoom.current = room;
    const t = setTimeout(() => {
      M([]);
      F([]);
      C(null);
      Q('');
    }, 0);
    return () => clearTimeout(t);
  }, [room]);

  useEffect(() => {
    const timer = setInterval(() => {
      const c = active.current;
      if (!c) return;
      V(c.getRooms().filter(r => r.getMyMembership() === 'invite').map(r => r.roomId));
      const r = c.getRoom(currentRoom.current);
      Y(c.getSyncState() || 'Waiting');
      try {
        M(readHistory(r, c.getUserId()));
        F(attachmentRows(r, c.getUserId()).map(row => ({ id: row.id, sender: row.sender, name: row.name, size: row.size })));
      } catch {
        M([]);
        F([]);
      }
    }, 1000);
    return () => {
      clearInterval(timer);
      active.current?.stopClient();
      release.current?.();
    };
  }, []);

  async function run(fn) {
    B(true);
    try {
      await fn();
    } catch {
      S('Operation failed. Check sync, credentials, membership, or encryption. Do not retry in plaintext.');
    } finally {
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
        S('Connected; wait for sync. Peer trust is NOT verified.');
      } catch (e) {
        release.current?.();
        release.current = null;
        throw e;
      } finally {
        P('');
      }
    });
  }

  return (
    <main style={{ maxWidth: 720, margin: '24px auto', padding: 20, fontFamily: 'system-ui' }}>
      <h1>ManChat encrypted personal chat lab</h1>
      <p>Disposable local test accounts only. Peer identity is unverified. Never send real private data.</p>
      <p role="status">{status}</p>
      {!identity ? (
        <section>
          <label>
            Account{' '}
            <select value={user} onChange={e => U(e.target.value)} disabled={busy}>
              <option>alice</option>
              <option>bob</option>
            </select>
          </label>
          <p>
            <label>
              Password <input type="password" value={password} onChange={e => P(e.target.value)} disabled={busy} />
            </label>
          </p>
          <button disabled={busy || !password || !!sessionStorage.getItem(SESSION_KEY)} onClick={() => connect(false)}>
            Create device
          </button>{' '}
          <button disabled={busy || !sessionStorage.getItem(SESSION_KEY)} onClick={() => connect(true)}>
            Resume device
          </button>
        </section>
      ) : (
        <section>
          <p>{identity} → {peerFor(identity)}</p>
          <button
            disabled={busy}
            onClick={() => run(async () => {
              const r = await createPrivateRoom(client, identity);
              R(r.room_id);
              S('Room created; ask peer to accept invite.');
            })}
          >
            Create encrypted room
          </button>
          <p>Invitations:</p>
          {invites.map(id => (
            <p key={id}>
              <button
                disabled={busy}
                onClick={() => run(async () => {
                  await client.joinRoom(id);
                  R(id);
                  S('Joined; wait for sync.');
                })}
              >
                Join {id}
              </button>
            </p>
          ))}
          <p>
            <label>
              Room ID <input value={room} onChange={e => R(e.target.value)} disabled={busy} />
            </label>
          </p>
          <p>Sync: {sync} · Loaded messages: {messages.length}</p>
          <p>
            <button
              disabled={busy || !room || sync !== 'SYNCING'}
              onClick={() => run(async () => {
                const rows = await loadOlder(client, room, identity);
                M(rows);
                S('History loaded; missing keys may prevent decryption.');
              })}
            >
              Load older events (30)
            </button>
          </p>
          <p>
            <label>
              Search loaded decrypted messages <input value={query} onChange={e => Q(e.target.value)} maxLength={200} />
            </label>
          </p>
          <div style={{ border: '1px solid #888', padding: 12, minHeight: 100, maxHeight: 360, overflow: 'auto' }}>
            {searchHistory(messages, query).map((m, i) => (
              <p key={m.id || i}>
                <strong>{m.sender}: </strong>{m.text}
              </p>
            ))}
          </div>
          <form
            onSubmit={e => {
              e.preventDefault();
              run(async () => {
                if (halt.current) throw Error('Sending stopped');
                try {
                  const r = await sendText(client, room, identity, text);
                  T('');
                  W(`m.room.encrypted · ciphertext length ${r.ciphertextLength} · event ${r.eventId}`);
                  S('Encrypted wire event confirmed.');
                } catch {
                  halt.current = true;
                  setHalted(true);
                  S('Send/check failed; sending disabled until reload. Check room before retrying.');
                }
              });
            }}
          >
            <p>
              <input value={text} onChange={e => T(e.target.value)} maxLength={4000} placeholder="Test message" disabled={busy || halted} />
              <button disabled={busy || halted || sync !== 'SYNCING' || !room || !text.trim()}>Send encrypted</button>
            </p>
          </form>
          <p>{wire}</p>
          <h2>Encrypted attachments (test files only)</h2>
          <input type="file" disabled={busy || halted} onChange={e => C(e.target.files?.[0] || null)} />
          <button
            disabled={busy || halted || !chosen || !room || sync !== 'SYNCING'}
            onClick={() => run(async () => {
              try {
                await sendFile(client, room, identity, chosen);
                C(null);
                S('Encrypted attachment wire event confirmed.');
              } catch {
                halt.current = true;
                setHalted(true);
                S('Attachment send failed; sending disabled until reload.');
              }
            })}
          >
            Encrypt and send file
          </button>
          {files.map(f => (
            <p key={f.id}>
              {f.sender}: {f.name} ({f.size} bytes){' '}
              <button
                disabled={busy}
                onClick={() => run(async () => {
                  const result = await downloadFile(client, room, identity, f.id);
                  const url = URL.createObjectURL(new Blob([result.data], { type: 'application/octet-stream' }));
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = result.name;
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 30000);
                  S('Integrity verified; decrypted file downloaded.');
                })}
              >
                Verify and download
              </button>
            </p>
          ))}
          <button
            disabled={busy}
            onClick={() => run(async () => {
              await revokeDevice(client, sessionStorage);
              active.current = null;
              setClient(null);
              release.current?.();
              release.current = null;
              I(null);
              R('');
              M([]);
              F([]);
              C(null);
              W('');
              S('Test device revoked.');
            })}
          >
            Revoke test device
          </button>
        </section>
      )}
      {identity && client && <DeviceSecurityPanel key={identity} client={client} />}
    </main>
  );
}

createRoot(document.getElementById('root')).render(<Lab />);
