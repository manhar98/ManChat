// Man Chat: video capture foundation. No network transmission or recording.
export const stopVideoStream = (stream) => {
  stream?.getTracks().forEach(track => track.stop());
};

export async function getVideoStream({ facingMode = 'user', deviceId, exactFacing = false, audio = true, signal } = {}) {
  if (signal?.aborted) throw new DOMException('Camera request cancelled', 'AbortError');
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Camera access requires a supported browser on HTTPS or localhost');
  }
  if (!['user', 'environment'].includes(facingMode)) throw new Error('Invalid camera facing mode');
  if (deviceId !== undefined && (typeof deviceId !== 'string' || !deviceId)) throw new Error('Invalid camera device');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: audio ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : false,
      video: {
        width: { ideal: 1280 }, height: { ideal: 720 },
        frameRate: { ideal: 24, max: 30 },
        ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: exactFacing ? { exact: facingMode } : { ideal: facingMode } }),
      },
    });
    // getUserMedia itself is not abortable. Dispose late permission results.
    if (signal?.aborted) throw new DOMException('Camera request cancelled', 'AbortError');
    if (!stream.getVideoTracks().some(track => track.readyState === 'live')) throw new Error('No live camera track');
    if (audio && !stream.getAudioTracks().some(track => track.readyState === 'live')) throw new Error('No live microphone track');
    return stream;
  } catch (error) {
    stopVideoStream(stream);
    const messages = {
      NotAllowedError: 'Allow camera and microphone permission in your browser',
      NotFoundError: 'Camera or requested microphone not found',
      NotReadableError: 'Camera or microphone is unavailable or in use',
      OverconstrainedError: 'Requested camera settings are not available',
    };
    if (messages[error.name]) throw new Error(messages[error.name], { cause: error });
    throw error;
  }
}

export const setCameraEnabled = (stream, enabled) => {
  stream?.getVideoTracks().forEach(track => { if (track.readyState === 'live') track.enabled = Boolean(enabled); });
};
export const setMicrophoneEnabled = (stream, enabled) => {
  stream?.getAudioTracks().forEach(track => { if (track.readyState === 'live') track.enabled = Boolean(enabled); });
};
