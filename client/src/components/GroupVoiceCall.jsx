import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createGroupVoiceSession } from '../utils/groupVoiceSession.js';
import { groupCallElapsed, groupPhaseLabel, groupRingMode } from '../utils/groupVoicePresentation.js';
import { createGroupSpeakingMonitor, participantStatus } from '../utils/groupVoiceParticipants.js';
import GroupVoiceAudioControls from './GroupVoiceAudioControls.jsx';
import { createCallSounds, formatCallDuration } from './callSounds.js';
import './GroupVoiceCall.css';

function RemoteAudio({ stream, audioControls }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !stream) return;
    el.srcObject = stream;
    let detach = null;
    if (audioControls) {
      Promise.resolve(audioControls.attachOutput(el))
        .then(fn => { detach = fn; })
        .catch(() => {});
    }
    Promise.resolve(el.play()).catch(() => {});
    return () => {
      detach?.();
      el.pause();
      el.srcObject = null;
    };
  }, [stream, audioControls]);
  return <audio ref={ref} autoPlay playsInline hidden />;
}

export default forwardRef(function GroupVoiceCall({ socket, userId,  apiUrl = (import.meta.env.VITE_API_URL || "http://localhost:5000"), authToken }, ref) {
  const session = useRef(null);
  const timer = useRef(null);
  const sounds = useRef(null);
  const speakingMonitor = useRef(null);
  const [view, setView] = useState(null);
  const [notice, setNotice] = useState('');
  const [localStream, setLocalStream] = useState(null);
  const [streams, setStreams] = useState({});
  const [states, setStates] = useState({});
  const [audioControls, setAudioControls] = useState(null);
  const [audioState, setAudioState] = useState(null);
  const [speaking, setSpeaking] = useState({});
  const [query, setQuery] = useState('');
  const [now, setNow] = useState(Date.now);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [showList, setShowList] = useState(false);
  const [soundReady, setSoundReady] = useState(true);

  useImperativeHandle(ref, () => ({
    open(group) {
      setQuery('');
      setConfirmEnd(false);
      setShowList(false);
      sounds.current?.enable();
      if (session.current) session.current.open(group);
      else setNotice('Connect to the server first');
    },
  }), []);

  useEffect(() => {
    const tone = createCallSounds(ready => setSoundReady(ready));
    sounds.current = tone;
    return () => {
      tone.dispose();
      sounds.current = null;
    };
  }, []);

  useEffect(() => {
    const monitor = createGroupSpeakingMonitor({ onChange: next => setSpeaking(next) });
    speakingMonitor.current = monitor;
    return () => {
      monitor.close();
      speakingMonitor.current = null;
    };
  }, []);

  useEffect(() => {
    if (!socket || !userId || !authToken) return;
    let alive = true;
    const request = async (path, { method = 'GET', body, signal } = {}) => {
      const res = await fetch(`${apiUrl.replace(/\/$/, '')}${path}`, {
        method,
        signal,
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${authToken}`,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) throw new Error(data.message || `Request failed (${res.status})`);
      return data;
    };
    const controller = createGroupVoiceSession({
      socket,
      userId: String(userId),
      request,
      onView: v => {
        if (!alive) return;
        setView(v);
        if (!v) {
          setConfirmEnd(false);
          setShowList(false);
        }
      },
      onNotice: m => {
        if (!alive) return;
        setNotice(m);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setNotice(''), 7000);
      },
      onLocalStream: s => { if (alive) setLocalStream(s); },
      onStream: (id, s) => {
        if (!alive) return;
        setStreams(old => {
          if (!id) return {};
          const next = { ...old };
          if (s) next[id] = s;
          else delete next[id];
          return next;
        });
      },
      onPeerState: (id, s) => {
        if (!alive) return;
        setStates(old => (id ? { ...old, [id]: s } : {}));
      },
      onAudioControls: c => { if (alive) setAudioControls(c); },
      onAudioState: st => { if (alive) setAudioState(st); },
    });
    session.current = controller;
    return () => {
      controller.dispose();
      alive = false;
      session.current = null;
      clearTimeout(timer.current);
    };
  }, [socket, userId, apiUrl, authToken]);

  const ringMode = groupRingMode(view, String(userId));
  useEffect(() => {
    if (ringMode) sounds.current?.enable();
    sounds.current?.setMode(ringMode);
  }, [ringMode]);

  const connectedAt = view?.snapshot?.connectedAt;
  useEffect(() => {
    if (!connectedAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [connectedAt]);

  const allStreams = useMemo(() => {
    const map = { ...streams };
    if (localStream && userId) map[String(userId)] = localStream;
    return map;
  }, [streams, localStream, userId]);

  useEffect(() => {
    speakingMonitor.current?.sync(allStreams);
  }, [allStreams]);

  if (typeof document === 'undefined') return null;

  const action = (name, ...args) => {
    sounds.current?.enable();
    speakingMonitor.current?.resume();
    return session.current?.[name]?.(...args);
  };

  const snap = view?.snapshot;
  const phase = view?.phase;
  const host = snap?.hostId === String(userId);
  const active = phase === 'active';
  const elapsedMs = groupCallElapsed(snap, now);
  const duration = elapsedMs !== null ? formatCallDuration(elapsedMs) : '00:00';
  const waiting = ['loading', 'preparing', 'starting', 'accepting', 'joining'].includes(phase);
  const locked = ['starting', 'joining'].includes(phase);
  const members = (view?.members || []).filter(m => String(m.name || '').toLowerCase().includes(query.toLowerCase()));
  const participants = snap?.participants || [];
  const muted = audioState?.muted ?? Boolean(view?.muted);

  return createPortal(
    <>
      {notice && (
        <div className="mgv-notice" role="status">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss notification">×</button>
        </div>
      )}
      {Object.entries(streams).map(([id, stream]) => (
        <RemoteAudio key={id} stream={stream} audioControls={audioControls} />
      ))}
      {view && (
        <div className="mgv-overlay">
          <section
            className={`mgv-card mgv-premium${phase === 'incoming' ? ' mgv-incoming' : ''}`}
            role="dialog"
            aria-label="Group voice call"
            aria-modal="true"
          >
            <header>
              <div>
                <small>GROUP VOICE</small>
                <h2>{view.groupName}</h2>
                <p>{groupPhaseLabel(view)}</p>
              </div>
              {!active && !locked && (
                <button type="button" className="mgv-close" onClick={() => action('close')} aria-label="Close voice call">×</button>
              )}
            </header>

            {view.error && <p role="alert" className="mgv-error">{view.error}</p>}

            {phase === 'select' && (
              <>
                {view.rejoinCall ? (
                  <button type="button" className="mgv-primary" onClick={() => action('rejoin')}>
                    Rejoin active call
                  </button>
                ) : (
                  <>
                    <div className="mgv-count">
                      <p>Select up to 3 members</p>
                      <span>{view.selected.length}/3 selected</span>
                    </div>
                    <input
                      className="mgv-search"
                      aria-label="Search members"
                      placeholder="Search members"
                      value={query}
                      onChange={e => setQuery(e.target.value)}
                    />
                    <div className="mgv-list">
                      {members.map(m => {
                        const checked = view.selected.includes(m.userId);
                        return (
                          <label key={m.userId} className="mgv-member">
                            <span className="mgv-avatar" aria-hidden="true">{(m.name || 'M').slice(0, 1).toUpperCase()}</span>
                            <span>{m.name || 'Member'}</span>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!checked && view.selected.length >= 3}
                              onChange={() => action('toggle', m.userId)}
                            />
                          </label>
                        );
                      })}
                      {!members.length && <p className="mgv-hint">No eligible members found.</p>}
                    </div>
                    <button
                      type="button"
                      className="mgv-primary"
                      disabled={!view.selected.length}
                      onClick={() => action('start')}
                    >
                      Start voice call ({view.selected.length}/3)
                    </button>
                  </>
                )}
              </>
            )}

            {waiting && (
              <div className="mgv-joining" role="status">
                <span>{groupPhaseLabel(view)}</span>
              </div>
            )}

            {phase === 'incoming' && (
              <>
                <div className="mgv-incoming-hero">
                  <div className="mgv-ring-avatar" data-ringing="true" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
                    </svg>
                  </div>
                  <p>Hosted by {view.names[snap?.hostId] || 'Group member'}</p>
                </div>
                {!soundReady && (
                  <div className="mgv-sound-hint">
                    <span>Ringtone muted by browser autoplay policy.</span>
                    <button type="button" onClick={() => sounds.current?.enable()}>Enable sound</button>
                  </div>
                )}
              </>
            )}

            {(active || phase === 'incoming') && (
              <>
                {active && (
                  <div className="mgv-call-status">
                    <span>{connectedAt ? 'Connected' : 'Ringing…'}</span>
                    <strong>{duration}</strong>
                  </div>
                )}
                <div className="mgv-grid" data-count={participants.length}>
                  {participants.map((p, i) => {
                    const own = p.user === String(userId);
                    const name = own ? 'You' : view.names[p.user] || `Member ${i + 1}`;
                    const remoteMuted = !own && Boolean(audioState?.remoteMuted?.[p.user]);
                    const info = remoteMuted && p.status === 'joined'
                      ? { label: 'Muted', tone: 'idle' }
                      : participantStatus(p, String(userId), muted, states[p.user], Boolean(streams[p.user]), Boolean(speaking[p.user]));
                    return (
                      <div key={p.user} className="mgv-person" data-tone={info.tone}>
                        <span className="mgv-avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
                        <strong>{name}</strong>
                        {p.user === snap?.hostId && <span className="mgv-host">Host</span>}
                        <div className="mgv-participant-status">
                          <span className="mgv-status-dot" aria-hidden="true" />
                          <small>{info.label}</small>
                        </div>
                        {info.tone === 'speaking' && (
                          <span className="mgv-speaking-bars" aria-hidden="true"><i /><i /><i /><i /></span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {active && (
              <>
                <button type="button" className="mgv-participants-toggle" onClick={() => setShowList(v => !v)}>
                  <span>Participants ({participants.length})</span>
                  <span>{showList ? '▲' : '▼'}</span>
                </button>
                {showList && (
                  <div className="mgv-participants">
                    {participants.map((p, i) => {
                      const own = p.user === String(userId);
                      const name = own ? 'You' : view.names[p.user] || `Member ${i + 1}`;
                      const info = participantStatus(p, String(userId), muted, states[p.user], Boolean(streams[p.user]), Boolean(speaking[p.user]));
                      return (
                        <div key={p.user} className="mgv-participant-row" data-tone={info.tone}>
                          <span className="mgv-avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
                          <div>
                            <strong>{name}</strong>
                            {p.user === snap?.hostId && <span className="mgv-host">Host</span>}
                            <small>{info.label}</small>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {phase === 'incoming' && (
              <div className="mgv-answer-controls">
                <button type="button" className="mgv-answer mgv-decline" onClick={() => action('close')}>
                  <span aria-hidden="true">✕</span>
                  Decline
                </button>
                <button type="button" className="mgv-answer mgv-accept" onClick={() => action('accept')}>
                  <span aria-hidden="true">📞</span>
                  Accept
                </button>
              </div>
            )}

            {active && (
              <div className="mgv-controls">
                {audioControls && audioState && (
                  <GroupVoiceAudioControls controls={audioControls} state={audioState} />
                )}
                <div className="mgv-hangup-actions">
                  <button type="button" className="mgv-leave-action" onClick={() => action('leave')}>Leave</button>
                  {host && (
                    <button type="button" className="mgv-danger" onClick={() => setConfirmEnd(true)}>End for everyone</button>
                  )}
                </div>
              </div>
            )}

            {active && host && confirmEnd && (
              <div className="mgv-end-confirm">
                <p>End the voice call for everyone?</p>
                <div>
                  <button type="button" onClick={() => setConfirmEnd(false)}>Cancel</button>
                  <button type="button" className="mgv-danger" onClick={() => { setConfirmEnd(false); action('end'); }}>End call</button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </>,
    document.body
  );
});
