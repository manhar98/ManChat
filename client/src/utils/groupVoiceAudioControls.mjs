// One instance per group call. The existing session owns the stream and peers.
export function createGroupVoiceAudioControls({ stream, mediaDevices = globalThis.navigator?.mediaDevices, onChange = () => {}, onError = () => {} } = {}) {
  if (!stream?.getAudioTracks) throw new TypeError('Existing local microphone stream required');
  const peers = new Map(), outputs = new Set(), remoteMuted = new Map();
  let muted = stream.getAudioTracks().every(t => !t.enabled), speakerMuted = false, outputId = '', closed = false, switching = false, pendingTrack = null;
  const snapshot = () => ({ muted, speakerMuted, outputId, switching, remoteMuted: Object.fromEntries(remoteMuted) });
  const publish = () => { if (!closed) onChange(snapshot()); };
  const assertOpen = () => { if (closed) throw new Error('Call already closed'); };
  function send(entry) { if (entry.channel?.readyState === 'open') { try { entry.channel.send(JSON.stringify({ type: 'mic-state', muted })); } catch (e) { onError(e); } } }
  function bindChannel(entry, channel) {
    if (closed || peers.get(entry.id) !== entry || entry.channel) { channel.close(); return; }
    entry.channel = channel;
    const open = () => send(entry);
    const message = event => {
      if (closed || peers.get(entry.id) !== entry || entry.channel !== channel || typeof event.data !== 'string' || event.data.length > 128) return;
      try { const data = JSON.parse(event.data); if (data.type !== 'mic-state' || typeof data.muted !== 'boolean') return; remoteMuted.set(entry.id, data.muted); publish(); } catch { /* ignore invalid message */ }
    };
    const close = () => { if (peers.get(entry.id) === entry && entry.channel === channel) { remoteMuted.delete(entry.id); publish(); } };
    channel.addEventListener('open', open); channel.addEventListener('message', message); channel.addEventListener('close', close);
    entry.unbind = () => { channel.removeEventListener('open', open); channel.removeEventListener('message', message); channel.removeEventListener('close', close); channel.close(); };
    send(entry);
  }
  function attachPeer(id, pc, initiator) {
    assertOpen(); id = String(id);
    if (peers.has(id)) throw new Error('Peer already registered');
    const entry = { id, pc, channel: null };
    peers.set(id, entry);
    const incoming = e => { if (e.channel.label === 'manchat-group-mic-v1') bindChannel(entry, e.channel); };
    entry.removeListener = () => pc.removeEventListener('datachannel', incoming);
    pc.addEventListener('datachannel', incoming);
    try { if (initiator) bindChannel(entry, pc.createDataChannel('manchat-group-mic-v1')); }
    catch (e) { detachPeer(id); throw e; }
    return () => detachPeer(id);
  }
  function detachPeer(id) {
    id = String(id); const entry = peers.get(id); if (!entry) return;
    peers.delete(id); entry.removeListener(); entry.unbind?.(); remoteMuted.delete(id); publish();
  }
  function setMuted(value) {
    assertOpen(); muted = Boolean(value); for (const track of stream.getAudioTracks()) track.enabled = !muted; if (pendingTrack) pendingTrack.enabled = !muted;
    for (const entry of peers.values()) send(entry); publish();
  }
  function setSpeakerMuted(value) { assertOpen(); speakerMuted = Boolean(value); for (const el of outputs) el.muted = speakerMuted; publish(); }
  async function attachOutput(el) {
    assertOpen(); outputs.add(el); el.muted = speakerMuted;
    if (outputId && typeof el.setSinkId === 'function') { try { await el.setSinkId(outputId); } catch (e) { if (!closed) onError(e); } }
    return () => outputs.delete(el);
  }
  function detachOutput(el) { outputs.delete(el); }
  async function setOutput(id = '') {
    assertOpen(); if (!outputs.size) throw new Error('No remote audio yet');
    const elements = [...outputs]; if (elements.some(el => typeof el.setSinkId !== 'function')) throw new Error('Audio output selection is not supported by this browser');
    const previous = elements.map(el => el.sinkId || '');
    try { for (const el of elements) { assertOpen(); await el.setSinkId(id); } assertOpen(); outputId = id; publish(); }
    catch (e) { if (!closed) { const results = await Promise.allSettled(elements.map((el,i) => el.setSinkId(previous[i]))); if (results.some(r=>r.status==='rejected')) onError(new Error('Output rollback incomplete; use system audio settings')); } throw e; }
  }
  async function selectOutput() { assertOpen(); if (!mediaDevices?.selectAudioOutput) throw new Error('Use the available output list or system audio settings'); const device = await mediaDevices.selectAudioOutput(); await setOutput(device.deviceId); }
  async function listDevices() { assertOpen(); if (!mediaDevices?.enumerateDevices) throw new Error('Device enumeration unavailable'); return (await mediaDevices.enumerateDevices()).filter(d => ['audioinput','audiooutput'].includes(d.kind)); }
  // The session must defer peer creation/renegotiation during this operation.
  async function switchMicrophone(deviceId) {
    assertOpen(); if (switching) throw new Error('Microphone change in progress');
    if (!mediaDevices?.getUserMedia) throw new Error('Microphone API unavailable');
    const old = stream.getAudioTracks()[0]; if (!old || old.readyState === 'ended') throw new Error('No live microphone');
    switching = true; publish(); let next, acquired; const changed = [];
    try {
      acquired = await mediaDevices.getUserMedia({ audio: { ...(deviceId ? {deviceId:{exact:deviceId}} : {}), echoCancellation:true, noiseSuppression:true, autoGainControl:true }, video:false });
      next = acquired.getAudioTracks()[0]; if (!next) throw new Error('No microphone track returned'); assertOpen(); pendingTrack = next; next.enabled = !muted;
      const topology = [...peers.values()];
      for (const entry of topology) {
        const sender = entry.pc.getSenders().find(s => s.track === old);
        if (!sender) throw new Error('Peer audio sender missing');
        await sender.replaceTrack(next); changed.push(sender); assertOpen();
      }
      if (topology.length !== peers.size || topology.some(e=>peers.get(e.id)!==e)) throw new Error('Participants changed; retry microphone selection');
      next.enabled = !muted; stream.addTrack(next); stream.removeTrack(old); old.stop();
      for (const t of acquired.getTracks()) if (t !== next) t.stop();
      publish(); return next;
    } catch (e) {
      const rollback = await Promise.allSettled(changed.map(s => s.replaceTrack(old)));
      if (rollback.some(r=>r.status==='rejected') && !closed) onError(new Error('Microphone rollback incomplete. Leave and rejoin the call.'));
      for (const t of acquired?.getTracks() || []) t.stop(); throw e;
    } finally { pendingTrack = null; switching = false; publish(); }
  }
  function close() { if (closed) return; closed = true; if (pendingTrack) pendingTrack.stop(); for (const id of [...peers.keys()]) detachPeer(id); outputs.clear(); remoteMuted.clear(); /* session stops its own stream */ }
  return { snapshot, attachPeer, detachPeer, setMuted, setSpeakerMuted, attachOutput, detachOutput, setOutput, selectOutput, listDevices, switchMicrophone, close };
}
