import { getGroupVoiceStream, stopGroupVoiceStream, createGroupVoiceMesh } from './groupVoiceWebRTC.js';
import { createGroupVoiceAudioControls } from './groupVoiceAudioControls.mjs';

const idOK = value => typeof value === 'string' && /^[a-f0-9]{24}$/.test(value);
const ownStatus = (snapshot, userId) => snapshot?.participants?.find(p => p.user === userId)?.status;
const final = new Set(['left', 'declined', 'missed']);
const endMessage = data => ({
  no_answer: 'No selected member answered or was available for voice calling.',
  blocked: 'Call ended because contact or group permissions changed.',
  network_error: 'Call ended due to a server or network error.',
  disconnected: 'Call ended because the connection was lost.',
  server_restart: 'Call ended because the server restarted.',
  cancelled: 'Group voice call cancelled.',
}[data?.endReason] || 'Group call ended');
const errorMessage = e => ({
  NotAllowedError: 'Microphone permission denied. Allow access and try again.',
  NotFoundError: 'Microphone not found.',
  NotReadableError: 'Microphone is busy or unavailable.',
  OverconstrainedError: 'Selected microphone is unavailable.',
}[e?.name] || e?.message || 'Group call failed');

export function toggleGroupInvite(selected, id, max = 3) {
  if (!idOK(id)) return selected;
  return selected.includes(id)
    ? selected.filter(x => x !== id)
    : selected.length < max ? [...selected, id] : selected;
}

export function createGroupVoiceSession({
  socket,
  userId,
  request,
  onView,
  onNotice = () => {},
  onStream = () => {},
  onPeerState = () => {},
  onLocalStream = () => {},
  onAudioControls = () => {},
  onAudioState = () => {},
  acquire = getGroupVoiceStream,
  stop = stopGroupVoiceStream,
  makeMesh = createGroupVoiceMesh,
}) {
  let live = true;
  let ready = false;
  let s = null;
  let registration = 0;
  let startUncertain = false;
  let pendingExits = 0;
  let connectionEpoch = 0;
  const listeners = [];

  const current = x => live && !!x && s === x;
  const publish = () => onView(s ? {
    phase: s.phase,
    groupId: s.groupId,
    groupName: s.groupName,
    names: { ...s.names },
    members: s.members || [],
    selected: [...(s.selected || [])],
    snapshot: s.snapshot || null,
    rejoinCall: s.rejoinCall || null,
    error: s.error || '',
    muted: !!s.muted,
    meshReady: !!s.mesh,
  } : null);

  const ack = (event, data) => new Promise((resolve, reject) => {
    if (!socket.connected) return reject(new Error('Socket disconnected'));
    socket.timeout(10000).emit(event, data, (err, res) => (
      err || !res?.success
        ? reject(Object.assign(new Error(res?.message || (err ? `Server response timed out (${event})` : `Invalid server response (${event})`)), { uncertain: !!err }))
        : resolve(res)
    ));
  });

  function sendExit(callId, event = 'group_call_leave', quiet = false) {
    if (!idOK(callId) || !socket.connected) return;
    const epoch = connectionEpoch;
    pendingExits++;
    ack(event, { callId })
      .catch(e => {
        if (live && epoch === connectionEpoch) {
          if (e.uncertain) startUncertain = true;
          if (!quiet) onNotice(errorMessage(e));
        }
      })
      .finally(() => {
        if (epoch === connectionEpoch) pendingExits--;
      });
  }

  function clear(text = '', exit = false, exitEvent = null) {
    const old = s;
    if (!old) return;
    s = null;
    old.abort.abort();
    old.audioControls?.close();
    const hadMesh = Boolean(old.mesh);
    old.mesh?.close();
    if (!hadMesh && old.stream) stop(old.stream);
    old.signals.length = 0;
    onAudioControls(null);
    onAudioState(null);
    onStream(null, null);
    onPeerState(null, null);
    onLocalStream(null);
    if (exit && old.snapshot?.status === 'active' && ['joined', 'invited'].includes(ownStatus(old.snapshot, userId))) {
      sendExit(
        old.snapshot.callId,
        exitEvent || (ownStatus(old.snapshot, userId) === 'invited'
          ? 'group_call_reject'
          : old.snapshot.hostId === userId ? 'group_call_end' : 'group_call_leave')
      );
    }
    publish();
    if (text && live) onNotice(text);
  }

  function create(groupId, groupName, phase) {
    return {
      groupId,
      groupName,
      phase,
      epoch: connectionEpoch,
      names: { [userId]: 'You' },
      members: [],
      selected: [],
      abort: new AbortController(),
      signals: [],
      muted: false,
      wasSwitching: false,
    };
  }

  const listen = (event, fn) => {
    socket.on(event, fn);
    listeners.push([event, fn]);
  };

  async function register() {
    const seq = ++registration;
    ready = false;
    try {
      await ack('group_call_capabilities', { voice: true });
      if (live && seq === registration && socket.connected) ready = true;
    } catch (e) {
      if (live && seq === registration && s) onNotice(errorMessage(e));
    }
  }

  async function open(group) {
    if (!live) return;
    if (s) { onNotice('Finish the current group call first'); return; }
    if (pendingExits) { onNotice('Previous call is closing. Try again after confirmation.'); return; }
    if (startUncertain) { onNotice('Previous call result is unknown. Reconnect or refresh before retrying.'); return; }
    if (!idOK(group?.id) || !socket.connected) { onNotice('Connect to the server first'); return; }
    const x = s = create(group.id, group.name || 'Group', 'loading');
    publish();
    try {
      if (!ready) await register();
      if (!current(x)) return;
      if (ready) {
        const info = await ack('group_call_rejoin_info', { groupId: x.groupId });
        if (!current(x)) return;
        if (info.available && info.call?.status === 'active' && ownStatus(info.call, userId) === 'left') {
          x.rejoinCall = info.call;
          x.phase = 'select';
          publish();
          request(`/api/groups/${x.groupId}`, { signal: x.abort.signal }).then(r => {
            if (current(x)) {
              for (const m of r.data?.members || []) {
                const u = m.user;
                if (u?._id && u.name && u._id !== userId) x.names[u._id] = u.name;
              }
              publish();
            }
          }).catch(() => {});
          return;
        }
      }
      const result = await request(`/api/group-calls/${x.groupId}/eligible-members`, { signal: x.abort.signal });
      if (!current(x)) return;
      x.members = (result.data?.members || []).filter(m => idOK(m.userId) && m.userId !== userId);
      for (const m of x.members) x.names[m.userId] = m.name;
      x.phase = 'select';
      publish();
    } catch (e) {
      if (current(x)) {
        x.error = errorMessage(e);
        x.phase = 'select';
        publish();
      }
    }
  }

  function toggle(id) {
    if (s?.phase === 'select' && s.members.some(m => m.userId === id)) {
      s.selected = toggleGroupInvite(s.selected, id);
      publish();
    }
  }

  async function setup(x) {
    if (!current(x) || x.mesh || x.settingUp || !x.stream || ownStatus(x.snapshot, userId) !== 'joined') return;
    x.settingUp = true;
    x.phase = 'active';
    if (!x.audioControls) {
      try {
        x.audioControls = createGroupVoiceAudioControls({
          stream: x.stream,
          onChange: state => {
            if (!current(x)) return;
            const prevSwitching = x.wasSwitching;
            x.wasSwitching = Boolean(state.switching);
            x.muted = Boolean(state.muted);
            onAudioState(state);
            if (prevSwitching && !state.switching) {
              x.mesh?.refreshMicrophone?.();
              if (x.snapshot) x.mesh?.updateParticipants?.(x.snapshot);
            }
            publish();
          },
          onError: e => { if (current(x)) onNotice(errorMessage(e)); },
        });
        onAudioControls(x.audioControls);
        onAudioState(x.audioControls.snapshot());
      } catch {
        x.audioControls = null;
      }
    }
    onLocalStream(x.stream);
    publish();
    try {
      const cfg = await ack('group_call_ice_config', { callId: x.snapshot.callId });
      if (!current(x)) return;
      x.mesh = makeMesh({
        socket,
        callId: x.snapshot.callId,
        userId,
        localStream: x.stream,
        audioControls: x.audioControls,
        iceServers: cfg.iceServers,
        iceTransportPolicy: cfg.iceTransportPolicy,
        onRemoteStream: (id, stream) => { if (current(x)) onStream(id, stream); },
        onPeerState: (id, state) => { if (current(x)) onPeerState(id, state); },
        onError: e => { if (current(x)) onNotice(errorMessage(e)); },
        onClosed: reason => {
          if (current(x)) {
            clear(reason === 'microphone_ended' ? 'Microphone disconnected. Rejoin with an available microphone.' : 'Group voice disconnected', true);
          }
        },
      });
      x.mesh.updateParticipants(x.snapshot);
      if (!current(x)) return;
      for (const data of x.signals.splice(0)) x.mesh.handleSignal(data);
      publish();
    } catch (e) {
      if (current(x)) clear(errorMessage(e), true);
    }
  }

  function update(x, data) {
    if (!current(x) || !idOK(data?.callId) || data.groupId !== x.groupId || !Array.isArray(data.participants) || data.participants.length < 2 || data.participants.length > 4 || data.callType !== 'voice') return;
    if (x.snapshot && x.snapshot.callId !== data.callId) return;
    if (Number.isSafeInteger(data.revision) && Number.isSafeInteger(x.snapshot?.revision) && data.revision < x.snapshot.revision) return;
    if (Number.isSafeInteger(x.snapshot?.revision) && !Number.isSafeInteger(data.revision)) return;
    if (data.status !== 'active') { clear('Group call ended'); return; }
    if (x.snapshot && !Number.isSafeInteger(data.revision)) {
      const prev = new Map(x.snapshot.participants.map(p => [p.user, p]));
      data = {
        ...data,
        connectedAt: data.connectedAt || x.snapshot.connectedAt,
        participants: data.participants.map(p => {
          const old = prev.get(p.user);
          return old && (final.has(old.status) || (old.status === 'joined' && p.status === 'invited')) ? old : p;
        }),
      };
    }
    const status = ownStatus(data, userId);
    if (!['joined', 'invited'].includes(status)) { clear('Group call unavailable'); return; }
    x.snapshot = data;
    if (status === 'joined') {
      x.phase = 'active';
      if (x.mesh) {
        try { x.mesh.updateParticipants(data); }
        catch (e) { clear(errorMessage(e), true); return; }
      } else {
        setup(x);
      }
    }
    if (current(x)) publish();
  }

  async function start() {
    const x = s;
    if (!x || x.phase !== 'select' || !x.selected.length) return;
    x.phase = 'preparing';
    x.error = '';
    publish();
    try {
      if (!ready) {
        await register();
        if (!ready) throw new Error('Group calling is not registered');
      }
      if (!current(x)) return;
      await request(`/api/group-calls/${x.groupId}/prepare`, {
        method: 'POST',
        body: { memberIds: x.selected, callType: 'voice' },
        signal: x.abort.signal,
      });
      if (!current(x)) return;
      const stream = await acquire({ signal: x.abort.signal });
      if (!current(x)) { stop(stream); return; }
      x.stream = stream;
      x.phase = 'starting';
      publish();
      const result = await ack('group_call_start', {
        groupId: x.groupId,
        memberIds: x.selected,
        callType: 'voice',
      });
      if (!current(x)) {
        if (result.status === 'active' && connectionEpoch === x.epoch && !s) sendExit(result.callId, 'group_call_end');
        return;
      }
      update(x, result);
    } catch (e) {
      if (current(x) && !x.snapshot) {
        if (x.phase === 'starting' && e.uncertain) {
          startUncertain = true;
          clear('Call result unknown. Reconnect or refresh before retrying.');
          return;
        }
        if (x.stream) { stop(x.stream); x.stream = null; }
        x.error = errorMessage(e);
        x.phase = 'select';
        publish();
      } else if (current(x)) {
        onNotice(errorMessage(e));
      }
    }
  }

  async function accept() {
    const x = s;
    if (!x || !(x.phase === 'incoming' || (x.phase === 'select' && x.rejoinCall))) return;
    const rejoining = x.phase === 'select';
    if (rejoining) x.snapshot = x.rejoinCall;
    x.phase = rejoining ? 'preparing' : 'accepting';
    x.error = '';
    publish();
    try {
      const stream = await acquire({ signal: x.abort.signal });
      if (!current(x)) { stop(stream); return; }
      x.stream = stream;
      x.phase = 'joining';
      publish();
      const result = await ack(rejoining ? 'group_call_rejoin' : 'group_call_accept', { callId: x.snapshot.callId });
      if (!current(x)) {
        if (result.status === 'active' && ownStatus(result, userId) === 'joined' && connectionEpoch === x.epoch && !s) sendExit(result.callId);
        return;
      }
      update(x, result);
    } catch (e) {
      if (current(x)) {
        if (e.uncertain && ownStatus(x.snapshot, userId) === 'joined') return;
        const uncertain = e.uncertain && x.phase === 'joining';
        const callId = x.snapshot?.callId;
        clear(errorMessage(e), true);
        if (uncertain) sendExit(callId, 'group_call_leave', true);
      }
    }
  }

  function rejoin() {
    if (s?.phase === 'select' && s.rejoinCall) return accept();
  }

  function leave() {
    if (s?.phase === 'active') clear('', true, 'group_call_leave');
  }

  function end() {
    if (s?.phase === 'active' && s.snapshot?.hostId === userId) clear('', true, 'group_call_end');
  }

  function close() {
    if (!s || ['starting', 'joining'].includes(s.phase)) return;
    clear('', true);
  }

  function mute(value) {
    if (s?.phase !== 'active' || !s.stream) return;
    s.muted = typeof value === 'boolean' ? value : !s.muted;
    for (const track of s.stream.getAudioTracks()) track.enabled = !s.muted;
    s.audioControls?.setMuted(s.muted);
    s.mesh?.setMuted?.(s.muted);
    publish();
  }

  listen('connect', register);
  listen('disconnect', () => {
    registration++;
    connectionEpoch++;
    pendingExits = 0;
    ready = false;
    startUncertain = false;
    clear('Group call disconnected');
  });
  listen('group_call_started', data => {
    if (s?.phase === 'starting' && data?.hostId === userId && data.groupId === s.groupId) {
      update(s, data);
      return;
    }
    if (!data || s?.snapshot?.callId === data.callId) return;
    if (data.hostId === userId && data.status === 'active') sendExit(data.callId, 'group_call_end');
  });
  listen('group_call_incoming', data => {
    if (!idOK(data?.callId) || !idOK(data.groupId) || data.callType !== 'voice' || data.status !== 'active' ||
        !Array.isArray(data.participants) || data.participants.length < 2 || data.participants.length > 4 ||
        ownStatus(data, userId) !== 'invited') return;
    if (s?.snapshot?.callId === data.callId) return;
    if (s) { sendExit(data.callId, 'group_call_reject'); return; }
    const x = s = create(data.groupId, 'Group', 'incoming');
    x.snapshot = data;
    publish();
    request(`/api/groups/${x.groupId}`, { signal: x.abort.signal }).then(r => {
      if (current(x)) {
        x.groupName = r.data?.name || 'Group';
        for (const m of r.data?.members || []) {
          const u = m.user;
          if (u?._id && u.name && u._id !== userId) x.names[u._id] = u.name;
        }
        publish();
      }
    }).catch(() => {});
  });
  listen('group_call_updated', data => {
    if (s?.snapshot && s.snapshot.callId === data?.callId) update(s, data);
  });
  for (const event of ['group_call_ended', 'group_call_removed']) {
    listen(event, data => {
      if (s?.snapshot && s.snapshot.callId === data?.callId) {
        clear(event === 'group_call_removed'
          ? ({ answered_elsewhere: 'Group call answered on another device', missed: 'Missed group call', declined: 'Group call declined', left: 'You left the group call' }[data.status] || 'Group call unavailable')
          : endMessage(data));
      }
    });
  }
  listen('group_call_signal', data => {
    if (!s?.snapshot || s.snapshot.callId !== data?.callId) return;
    if (s.mesh) s.mesh.handleSignal(data);
    else if (s.signals.length < 768) s.signals.push(data);
  });
  if (socket.connected) register();

  return {
    open,
    toggle,
    start,
    accept,
    rejoin,
    leave,
    end,
    close,
    mute,
    dispose() {
      if (!live) return;
      clear('', true);
      live = false;
      registration++;
      for (const [event, fn] of listeners) socket.off(event, fn);
    },
  };
}
