// Original synthesized tones. No audio download, recording or microphone access.
export function formatCallDuration(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  const s = seconds % 60;
  const pad = n => String(n).padStart(2, "0");
  return h ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function createCallSounds(onAvailability = () => {}) {
  let context = null;
  let timer = null;
  let mode = null;
  let disposed = false;
  let resuming = false;
  const nodes = new Set();

  const stopBurst = () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
    for (const node of [...nodes]) {
      try { node.osc.stop(); } catch { /* already ended */ }
      node.clean();
    }
  };
  const note = (frequency, offset, length, volume) => {
    const osc = context.createOscillator();
    const gain = context.createGain();
    const at = context.currentTime + offset;
    osc.type = "sine";
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.035);
    gain.gain.setValueAtTime(volume, at + length - 0.045);
    gain.gain.linearRampToValueAtTime(0, at + length);
    osc.connect(gain);
    gain.connect(context.destination);
    const node = { osc, clean: () => {
      nodes.delete(node);
      osc.onended = null;
      osc.disconnect();
      gain.disconnect();
    } };
    nodes.add(node);
    osc.onended = node.clean;
    try { osc.start(at); osc.stop(at + length + 0.01); }
    catch (error) { node.clean(); throw error; }
  };
  const burst = () => {
    if (!mode || disposed || context?.state !== "running") return;
    try {
      if (mode === "incoming") {
        note(660, 0, .24, .045);
        note(880, .3, .24, .045);
        note(660, .6, .24, .045);
      } else {
        note(440, 0, .7, .035);
        note(480, 0, .7, .035);
      }
    } catch { stopBurst(); onAvailability(false); }
  };
  const sync = () => {
    stopBurst();
    if (disposed) return;
    const ready = context?.state === "running";
    onAvailability(ready);
    if (ready && mode) {
      timer = setInterval(burst, mode === "incoming" ? 2400 : 3000);
      burst();
    }
  };
  const enable = () => {
    if (disposed || resuming || context?.state === "running") return;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) { onAvailability(false); return; }
      if (!context) {
        context = new AudioContext();
        context.onstatechange = sync;
      }
      if (context.state === "running") { sync(); return; }
      resuming = true;
      Promise.resolve(context.resume()).then(() => {
        resuming = false;
        if (!disposed) sync();
      }).catch(() => {
        resuming = false;
        if (!disposed) onAvailability(false);
      });
    } catch { resuming = false; onAvailability(false); }
  };
  return {
    enable,
    setMode(next) {
      if (disposed || mode === next) return;
      mode = next === "incoming" || next === "ringing" ? next : null;
      sync();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      mode = null;
      stopBurst();
      if (context) {
        context.onstatechange = null;
        try { Promise.resolve(context.close()).catch(() => {}); } catch { /* already closed */ }
        context = null;
      }
    },
  };
}
