export const RTC_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
  iceCandidatePoolSize: 4,
};

export const stopMediaStream = (stream) => {
  stream?.getTracks().forEach(track => track.stop());
};

export const getMicrophoneStream = async () => {
  if (!window.isSecureContext) throw new Error('Voice calling requires HTTPS or localhost');
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone is not supported in this browser');
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      video: false,
    });
  } catch (error) {
    if (error.name === 'NotAllowedError') throw new Error('Please allow microphone permission', { cause: error });
    if (error.name === 'NotFoundError') throw new Error('Microphone not found', { cause: error });
    if (error.name === 'NotReadableError') throw new Error('Microphone is unavailable or in use', { cause: error });
    throw error;
  }
};

export const createVoicePeer = ({ socket, callId, isCaller, localStream,
  iceServers = RTC_CONFIG.iceServers, iceTransportPolicy = 'all', onRemoteStream, onConnectionState, onError }) => {
  const peer = new RTCPeerConnection({ ...RTC_CONFIG, iceServers, iceTransportPolicy });
  const remoteStream = new MediaStream();
  const pendingCandidates = [];
  let closed = false;
  let signalQueue = Promise.resolve();
  try {
    localStream.getAudioTracks().forEach(track => peer.addTrack(track, localStream));
  } catch (error) {
    peer.close();
    throw error;
  }
  const sendSignal = signal => new Promise((resolve, reject) => {
    if (closed || !socket.connected) return reject(new Error('Call disconnected'));
    socket.timeout(8000).emit('call_signal', { callId, signal }, (error, response) => {
      if (error) return reject(new Error('Call signaling timeout'));
      if (!response?.success) return reject(new Error(response?.message || 'Call signaling failed'));
      resolve(response);
    });
  });
  peer.onicecandidate = event => {
    if (!event.candidate || closed) return;
    sendSignal({ type: 'ice', candidate: event.candidate.toJSON() })
      .catch(error => { if (!closed) onError?.(error); });
  };
  peer.ontrack = event => {
    if (closed) return;
    if (!remoteStream.getTracks().some(track => track.id === event.track.id)) remoteStream.addTrack(event.track);
    onRemoteStream?.(remoteStream);
  };
  peer.onconnectionstatechange = () => {
    if (closed) return;
    onConnectionState?.(peer.connectionState);
    if (!closed && peer.connectionState === 'failed') onError?.(new Error('Voice connection failed'));
  };
  const flushCandidates = async () => {
    while (!closed && pendingCandidates.length) await peer.addIceCandidate(pendingCandidates.shift());
  };
  const enqueue = task => {
    const result = signalQueue.then(() => { if (!closed) return task(); });
    signalQueue = result.catch(() => {});
    return result;
  };
  const startOffer = () => enqueue(async () => {
    if (!isCaller || peer.localDescription) return;
    const offer = await peer.createOffer();
    if (closed) return;
    await peer.setLocalDescription(offer);
    if (!closed) await sendSignal({ type: 'offer', sdp: peer.localDescription.sdp });
  });
  const handleSignal = data => enqueue(async () => {
    if (String(data?.callId) !== String(callId)) return;
    const signal = data.signal;
    if (!signal) return;
    if (signal.type === 'offer' && !isCaller) {
      await peer.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
      await flushCandidates();
      if (closed) return;
      const answer = await peer.createAnswer();
      if (closed) return;
      await peer.setLocalDescription(answer);
      if (!closed) await sendSignal({ type: 'answer', sdp: peer.localDescription.sdp });
    } else if (signal.type === 'answer' && isCaller) {
      await peer.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
      await flushCandidates();
    } else if (signal.type === 'ice' && signal.candidate) {
      if (!peer.remoteDescription) {
        if (pendingCandidates.length >= 256) throw new Error('Too many pending ICE candidates');
        pendingCandidates.push(signal.candidate);
      } else {
        await peer.addIceCandidate(signal.candidate);
      }
    }
  });
  const setMuted = muted => localStream.getAudioTracks().forEach(track => { track.enabled = !muted; });
  const close = () => {
    if (closed) return;
    closed = true;
    peer.onicecandidate = peer.ontrack = peer.onconnectionstatechange = null;
    pendingCandidates.length = 0;
    try { peer.close(); } finally {
      stopMediaStream(localStream);
      stopMediaStream(remoteStream);
    }
  };
  return { peer, startOffer, handleSignal, setMuted, close,
    getLocalStream: () => localStream,
    getRemoteStream: () => remoteStream,
    getConnectionState: () => peer.connectionState,
  };
};
