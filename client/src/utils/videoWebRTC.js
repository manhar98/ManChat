// Man Chat: one-to-one video peer. Session, socket listeners and permissions
// are owned by the calling UI. Start only after an authenticated call is accepted.
import { getVideoStream, stopVideoStream } from './videoMedia.js';

export function createVideoPeer({ socket, callId, isCaller, localStream,
  upgradeVoice = false, iceServers, iceTransportPolicy = 'all', onRemoteStream, onConnectionState, onError }) {
  if (!socket?.connected || typeof callId !== 'string' || !callId || typeof isCaller !== 'boolean') {
    throw new Error('Invalid or disconnected video call session');
  }
  if (!Array.isArray(iceServers) || !['all', 'relay'].includes(iceTransportPolicy)) {
    throw new Error('Invalid video ICE configuration');
  }
  const audio = localStream?.getAudioTracks().filter(t => t.readyState === 'live') || [];
  const video = localStream?.getVideoTracks().filter(t => t.readyState === 'live') || [];
  if (audio.length !== 1 || video.length !== (upgradeVoice ? 0 : 1)) throw new Error('One live microphone and camera track are required');
  const remoteStream = new MediaStream();
  const peer = new RTCPeerConnection({ iceServers, iceTransportPolicy, iceCandidatePoolSize: 2 });
  const pendingCandidates = [];
  let closed = false, offerStarted = false, descriptionSent = false;
  let queue = Promise.resolve(), outgoing = Promise.resolve();
  const pendingLocal = [];
  let videoSender, videoTransceiver, stagedTrack;
  let upgraded = false, stageBusy = false;
  let cameraAbort = null, pendingCamera = null;
  try {
    peer.addTrack(audio[0], localStream);
    if (!upgradeVoice) videoSender = peer.addTrack(video[0], localStream);
    else if (isCaller) { videoTransceiver = peer.addTransceiver('video', {direction:'sendrecv'}); videoSender = videoTransceiver.sender; }
  } catch (error) {
    peer.close();
    throw error; // caller still owns the input stream if construction fails
  }

  const sendSignal = signal => new Promise((resolve, reject) => {
    if (closed || !socket.connected) return reject(new Error('Video call disconnected'));
    socket.timeout(8000).emit('call_signal', { callId, signal }, (error, result) => {
      if (error) return reject(new Error('Video signaling timed out'));
      if (!result?.success) return reject(new Error(result?.message || 'Video signaling failed'));
      resolve();
    });
  });
  const sendOrdered = signal => {
    const result = outgoing.then(() => { if (!closed) return sendSignal(signal); });
    outgoing = result.catch(() => {});
    return result;
  };
  const report = error => { if (!closed) onError?.(error); };
  const sendDescription = async description => {
    await sendOrdered({ type: description.type, sdp: description.sdp });
    if (closed) return;
    descriptionSent = true;
    for (const candidate of pendingLocal.splice(0)) sendOrdered({ type: 'ice', candidate }).catch(report);
  };
  peer.onicecandidate = ({ candidate }) => {
    if (closed || !candidate) return;
    const value = candidate.toJSON();
    if (!descriptionSent) {
      if (pendingLocal.length >= 128) { report(new Error('Too many local ICE candidates')); return; }
      pendingLocal.push(value);
    } else sendOrdered({ type: 'ice', candidate: value }).catch(report);
  };
  peer.ontrack = ({ track }) => {
    if (closed || !['audio', 'video'].includes(track.kind)) return;
    if (!remoteStream.getTracks().some(t => t.id === track.id)) remoteStream.addTrack(track);
    onRemoteStream?.(remoteStream);
  };
  peer.onconnectionstatechange = () => {
    if (closed) return;
    onConnectionState?.(peer.connectionState);
    if (peer.connectionState === 'failed') report(new Error('Video connection failed'));
  };
  const enqueue = task => {
    const result = queue.then(() => { if (!closed) return task(); });
    queue = result.catch(() => {});
    return result;
  };
  const flushCandidates = async () => {
    while (!closed && pendingCandidates.length) await peer.addIceCandidate(pendingCandidates.shift());
  };
  const startOffer = () => enqueue(async () => {
    if (!isCaller || offerStarted) return;
    offerStarted = true;
    const offer = await peer.createOffer();
    if (closed) return;
    await peer.setLocalDescription(offer);
    if (!closed) await sendDescription(peer.localDescription);
  });
  const handleSignal = data => enqueue(async () => {
    if (data?.callId !== callId || (data.callType !== 'video' && !(upgradeVoice && data.callType === 'voice'))) return;
    const signal = data.signal;
    if (!signal || typeof signal !== 'object') throw new Error('Invalid video signal');
    if (signal.type === 'offer' || signal.type === 'answer') {
      if (peer.remoteDescription || (signal.type === 'offer' ? isCaller : !isCaller || !peer.localDescription)) return;
      if (typeof signal.sdp !== 'string' || !signal.sdp || signal.sdp.length > 100000) throw new Error('Invalid video SDP');
      await peer.setRemoteDescription({ type: signal.type, sdp: signal.sdp });
      if (upgradeVoice && !isCaller && signal.type === 'offer') {
        videoTransceiver = peer.getTransceivers().find(t => t.receiver.track.kind === 'video');
        if (videoTransceiver) { videoTransceiver.direction = 'sendrecv'; videoSender = videoTransceiver.sender; }
      }
      await flushCandidates();
      if (closed || signal.type !== 'offer') return;
      const answer = await peer.createAnswer();
      if (closed) return;
      await peer.setLocalDescription(answer);
      if (!closed) await sendDescription(peer.localDescription);
    } else if (signal.type === 'ice') {
      if (!signal.candidate || typeof signal.candidate.candidate !== 'string') throw new Error('Invalid video ICE candidate');
      if (!peer.remoteDescription) {
        if (pendingCandidates.length >= 256) throw new Error('Too many pending ICE candidates');
        pendingCandidates.push(signal.candidate);
      } else await peer.addIceCandidate(signal.candidate);
    } else throw new Error('Unsupported video signal');
  });
  const setMuted = muted => { if (!closed) localStream.getAudioTracks().forEach(t => { t.enabled = !muted; }); };
  const setCameraEnabled = enabled => { if (!closed) localStream.getVideoTracks().forEach(t => { t.enabled = Boolean(enabled); }); };
  // A trackless, negotiated video sender allows upgrade without touching audio.
  const canUpgrade = () => !closed && upgradeVoice && !upgraded && !stageBusy && videoTransceiver?.currentDirection === 'sendrecv' && !!videoSender?.replaceTrack;
  const discardUpgrade = () => {
    const track = stagedTrack; stagedTrack = null;
    if (track) { track.enabled = false; localStream.removeTrack(track); track.stop(); }
  };
  const stageUpgrade = async track => {
    if (!canUpgrade() || stagedTrack || track?.kind !== 'video' || track.readyState !== 'live') throw new Error('Video upgrade is not supported by this connection');
    track.enabled = false; stagedTrack = track; stageBusy = true;
    try {
      await videoSender.replaceTrack(track);
      if (closed || stagedTrack !== track || track.readyState !== 'live') throw new Error('Video upgrade cancelled');
      localStream.addTrack(track);
    } catch (e) { if (stagedTrack === track) discardUpgrade(); else track.stop(); throw e; } finally { stageBusy = false; }
  };
  const commitUpgrade = () => {
    if (closed || !stagedTrack || stagedTrack.readyState !== 'live') throw new Error('Camera unavailable after video upgrade');
    stagedTrack.enabled = true; stagedTrack = null; upgraded = true;
  };
  // Replace only the video sender; the microphone and peer stay untouched.
  const switchCamera = async ({ deviceId, facingMode, enabled = true } = {}) => {
    if (closed || cameraAbort || !videoSender?.replaceTrack) throw new Error('Camera switching is unavailable or already in progress');
    if (!deviceId && !['user', 'environment'].includes(facingMode)) throw new Error('Choose a camera');
    const previous = localStream.getVideoTracks()[0];
    const settings = previous?.getSettings?.() || {};
    if (previous?.readyState === 'live' && ((deviceId && settings.deviceId === deviceId) || (!deviceId && settings.facingMode === facingMode))) return settings;
    const abort = cameraAbort = new AbortController();
    const check = () => { if (closed || abort.signal.aborted) throw new DOMException('Camera switch cancelled', 'AbortError'); };
    const capture = async options => {
      check();
      const stream = await getVideoStream({ ...options, audio: false, signal: abort.signal });
      pendingCamera = stream;
      check();
      const track = stream.getVideoTracks()[0];
      track.enabled = false; // Never transmit a newly acquired camera until installed.
      return track;
    };
    const install = async track => {
      check();
      await videoSender.replaceTrack(track);
      check();
      if (track.readyState !== 'live') throw new Error('New camera disconnected');
      for (const old of localStream.getVideoTracks()) { localStream.removeTrack(old); old.stop(); }
      localStream.addTrack(track);
      track.enabled = Boolean(enabled);
      pendingCamera = null; // ownership transferred to localStream
      return track.getSettings?.() || {};
    };
    const target = deviceId ? { deviceId } : { facingMode, exactFacing: true };
    let released = false;
    try {
      let next;
      try { next = await capture(target); }
      catch (error) {
        // Some phones cannot open two cameras simultaneously. Retry only on device-in-use errors.
        if (closed || abort.signal.aborted || previous?.readyState !== 'live' || !['NotReadableError','AbortError'].includes(error.cause?.name || error.name)) throw error;
        previous.stop(); released = true;
        next = await capture(target);
      }
      return await install(next);
    } catch (error) {
      stopVideoStream(pendingCamera); pendingCamera = null;
      // If we had to release the old camera, try restoring it; otherwise keep it untouched.
      if (!released && !closed && previous?.readyState === 'live' && videoSender.track !== previous) {
        try { await videoSender.replaceTrack(previous); } catch { /* UI will report the error */ }
      }
      if (released && !closed && !abort.signal.aborted && (settings.deviceId || ['user','environment'].includes(settings.facingMode))) {
        try { await install(await capture(settings.deviceId ? { deviceId: settings.deviceId } : { facingMode: settings.facingMode, exactFacing: true })); }
        catch { stopVideoStream(pendingCamera); pendingCamera = null; }
      }
      throw error;
    } finally {
      stopVideoStream(pendingCamera); pendingCamera = null;
      cameraAbort = null;
    }
  };
  const close = () => {
    if (closed) return;
    closed = true;
    discardUpgrade();
    cameraAbort?.abort();
    stopVideoStream(pendingCamera); pendingCamera = null;
    peer.onicecandidate = peer.ontrack = peer.onconnectionstatechange = null;
    pendingLocal.length = pendingCandidates.length = 0;
    try { peer.close(); } finally { stopVideoStream(localStream); stopVideoStream(remoteStream); }
  };
  return { peer, startOffer, handleSignal, setMuted, setCameraEnabled, switchCamera, canUpgrade, stageUpgrade, commitUpgrade, discardUpgrade, close,
    getLocalStream: () => localStream, getRemoteStream: () => remoteStream,
    getConnectionState: () => peer.connectionState };
}
