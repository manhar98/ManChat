export const MAX_RECORD_MS = 120000;
const MAX_BYTES = 10 * 1024 * 1024;
export function createVoiceRecorder({ mediaDevices, Recorder, FileCtor = globalThis.File, secure, onState = () => {}, onFile = () => {}, onError = () => {}, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let current = null;
  const release = s => {
    clearTimer(s.timer); clearTimer(s.stopTimer);
    s.stream?.getTracks().forEach(track => track.stop());
  };
  function cancel(notify = true) {
    const s = current;
    if (!s) return;
    current = null;
    try { if (s.recorder && s.recorder.state !== 'inactive') s.recorder.stop(); } catch { /* release below */ }
    release(s);
    if (notify) onState('idle');
  }
  function fail(s, message) { if (current !== s) return; cancel(); onError(message); }
  function stop() {
    const s = current;
    if (!s || s.phase !== 'recording') return;
    s.phase = 'stopping'; onState('stopping'); clearTimer(s.timer);
    s.stopTimer = setTimer(() => fail(s,'Recording could not finish. Try again.'),5000);
    try { s.recorder.stop(); } catch { fail(s,'Recording could not finish. Try again.'); }
  }
  async function start() {
    if (current) return;
    if (!secure || !mediaDevices?.getUserMedia || typeof Recorder !== 'function' || typeof FileCtor !== 'function') { onError('Voice recording requires HTTPS or localhost and a supported browser.'); return; }
    const mime = ['audio/webm;codecs=opus','audio/webm'].find(t => Recorder.isTypeSupported?.(t));
    if (!mime) { onError('WebM voice recording is not supported in this browser. Try Chrome or Edge.'); return; }
    const s = {phase:'requesting', chunks:[], bytes:0}; current = s; onState('requesting');
    try {
      const stream = await mediaDevices.getUserMedia({audio:true,video:false});
      if (current !== s) { stream.getTracks().forEach(t => t.stop()); return; }
      s.stream = stream;
      const r = s.recorder = new Recorder(stream,{mimeType:mime,audioBitsPerSecond:64000});
      r.ondataavailable = e => {
        if (current !== s || !e.data?.size) return;
        s.bytes += e.data.size;
        if (s.bytes > MAX_BYTES) { fail(s,'Recording exceeds 10 MB. Try a shorter recording.'); return; }
        s.chunks.push(e.data);
      };
      r.onerror = () => fail(s,'Microphone recording failed.');
      r.onstop = () => {
        if (current !== s) return;
        if (s.phase !== 'stopping') { fail(s,'Recording interrupted. Try again.'); return; }
        current = null; release(s); onState('idle');
        if (!s.bytes) { onError('No audio recorded. Try again.'); return; }
        const file = new FileCtor(s.chunks,'voice-message.webm',{type:'audio/webm'});
        onFile(file);
      };
      r.start(250); s.phase = 'recording'; onState('recording');
      s.timer = setTimer(stop, MAX_RECORD_MS);
    } catch { fail(s,'Microphone permission denied or recording unavailable.'); }
  }
  return {start,stop,cancel};
}
