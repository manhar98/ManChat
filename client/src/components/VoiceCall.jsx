import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createVoicePeer, getMicrophoneStream, stopMediaStream } from "../utils/voiceWebRTC.js";
import { getVideoStream } from "../utils/videoMedia.js";
import { createVideoPeer } from "../utils/videoWebRTC.js";
import { monitorVideoQuality, VIDEO_PROFILES } from "../utils/videoQuality.js";
import "./VoiceCall.css";
import { createCallSounds, formatCallDuration } from "./callSounds.js";

const idOf = (value) => String(value?._id || value?.id || value || "");
const labels = {
  preparing: "Requesting microphone…", dialing: "Starting call…", ringing: "Ringing…",
  incoming: "Incoming voice call", accepting: "Requesting microphone…",
  connecting: "Connecting audio…", connected: "Voice call connected", ending: "Ending call…",
};
const videoLabels = { ...labels, preparing: "Requesting camera and microphone…", incoming: "Incoming video call", accepting: "Requesting camera and microphone…", connecting: "Connecting video…", connected: "Video call connected" };
const callTypeOf = data => data?.callType === "video" ? "video" : "voice";

// Presentation-only icons; no new package required.
function CallGlyph({ name }) {
  const paths = {
    mic: <><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/></>,
    micOff: <><path d="m3 3 18 18M9 9v3a3 3 0 0 0 5 2M9 5a3 3 0 0 1 6 0v4M5 10v2a7 7 0 0 0 12 5M19 10v2a7 7 0 0 1-.3 2M12 19v3m-4 0h8"/></>,
    video: <><rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-4v12l-5-4"/></>,
    videoOff: <><path d="m3 3 18 18M9 5h5a2 2 0 0 1 2 2v3l5-4v12l-2-2M3 7v10a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-1"/></>,
    end: <path d="M3 15c0-5 18-5 18 0v3h-5v-3a12 12 0 0 0-8 0v3H3z"/>,
    flip: <><rect x="3" y="6" width="18" height="14" rx="3"/><path d="m8 6 2-3h4l2 3M9 11a4 4 0 0 1 6 1l1-2m-1 6a4 4 0 0 1-6-1l-1 2"/></>,
  };
  return <svg className="mc-wa-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
function CallControlLabel({ icon, children }) {
  return <><span className="mc-wa-control-circle"><CallGlyph name={icon}/></span><span className="mc-wa-control-label">{children}</span></>;
}

// Each surface owns only its video element, not the call's media tracks.
function VideoSurface({ stream, label, local = false, cameraOff = false, cameraVersion = 0 }) {
  const videoRef = useRef(null);
  const retryRef = useRef(null);
  const [display, setDisplay] = useState({ status: "waiting", mirror: local });

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    let alive = true;
    let generation = 0;
    let blocked = false;
    const watched = new Set();
    const tracks = () => stream?.getVideoTracks() || [];
    const refresh = () => {
      if (!alive) return;
      const liveTracks = tracks().filter(track => track.readyState === "live");
      const facing = liveTracks[0]?.getSettings?.().facingMode;
      // Mirror a front-facing (or unspecified) local camera, never the remote video.
      const mirror = local && facing !== "environment";
      let status = "waiting";
      if (liveTracks.length && liveTracks.every(track => track.muted || (local && !track.enabled))) status = "unavailable";
      else if (liveTracks.length && blocked) status = "blocked";
      else if (liveTracks.length && !el.paused && el.readyState >= 2 && el.videoWidth > 0) status = "playing";
      setDisplay(old => old.status === status && old.mirror === mirror ? old : { status, mirror });
    };
    const play = () => {
      if (!alive || !stream || !tracks().some(t => t.readyState === "live")) return;
      const attempt = ++generation;
      blocked = false;
      refresh();
      // Both video elements remain muted; the existing audio element owns playback.
      el.muted = true;
      try {
        Promise.resolve(el.play()).then(() => {
          if (alive && attempt === generation) refresh();
        }).catch(error => {
          if (!alive || attempt !== generation) return;
          blocked = error?.name !== "AbortError";
          refresh();
        });
      } catch {
        if (alive && attempt === generation) { blocked = true; refresh(); }
      }
    };
    const trackEvents = ["mute", "unmute", "ended"];
    const syncTracks = () => {
      const current = new Set(tracks());
      for (const track of watched) {
        if (!current.has(track)) {
          trackEvents.forEach(event => track.removeEventListener(event, refresh));
          watched.delete(track);
        }
      }
      for (const track of current) {
        if (!watched.has(track)) {
          watched.add(track);
          trackEvents.forEach(event => track.addEventListener(event, refresh));
        }
      }
      refresh();
    };
    const changedTracks = () => { syncTracks(); if (!blocked && el.paused) play(); };
    const mediaEvents = ["loadeddata", "playing", "pause", "waiting", "emptied", "resize"];
    mediaEvents.forEach(event => el.addEventListener(event, refresh));
    stream?.addEventListener("addtrack", changedTracks);
    stream?.addEventListener("removetrack", changedTracks);
    el.srcObject = stream || null;
    syncTracks();
    retryRef.current = play;
    play();
    return () => {
      alive = false;
      generation++;
      retryRef.current = null;
      mediaEvents.forEach(event => el.removeEventListener(event, refresh));
      stream?.removeEventListener("addtrack", changedTracks);
      stream?.removeEventListener("removetrack", changedTracks);
      for (const track of watched) trackEvents.forEach(event => track.removeEventListener(event, refresh));
      watched.clear();
      el.pause();
      el.srcObject = null;
      // Do not stop tracks here: the call session owns their lifetime.
    };
  }, [stream, local, cameraOff, cameraVersion]);

  const status = cameraOff ? "off" : stream ? display.status : "waiting";
  const hint = status === "off" ? (local ? "Your camera is off" : "Camera off") : status === "blocked" ? "Playback needs permission" : status === "unavailable" ? "Video unavailable" : local ? "Preparing camera…" : "Waiting for video…";
  return <div className={`mc-video-surface${local ? " mc-video-local" : ""}`} data-video-state={status}>
    <video ref={videoRef} autoPlay muted playsInline aria-label={label} className={display.mirror ? "mc-video-mirror" : ""} />
    {status !== "playing" && <div className="mc-video-placeholder">
      <span className="mc-video-initial" aria-hidden="true">{label.slice(0, 1).toUpperCase()}</span>
      <span className="mc-video-wait" role="status">{hint}</span>
      {status === "blocked" && <button type="button" className="mc-video-retry" onClick={() => retryRef.current?.()}>Play video</button>}
    </div>}
    <span className="mc-video-label">{label}</span>
  </div>;
}
// Local-only camera list; device IDs and labels are never sent to the server.
function CameraControls({ info, busy, error, onSwitch, canSwitch, cameraOff }) {
  const [devices, setDevices] = useState([]);
  useEffect(() => {
    let alive = true;
    const media = navigator.mediaDevices;
    const refresh = async () => {
      try {
        const list = await media?.enumerateDevices?.();
        if (alive) setDevices((list || []).filter(d => d.kind === "videoinput" && d.deviceId));
      } catch { if (alive) setDevices([]); }
    };
    refresh();
    media?.addEventListener?.("devicechange", refresh);
    return () => { alive = false; media?.removeEventListener?.("devicechange", refresh); };
  }, [info.deviceId, busy]);
  const facing = info.facingMode;
  const alternatives = devices.filter(d => d.deviceId !== info.deviceId);
  const flip = () => {
    if (facing === "user" || facing === "environment") onSwitch({ facingMode: facing === "user" ? "environment" : "user" });
    else if (alternatives.length) onSwitch({ deviceId: alternatives[0].deviceId });
  };
  return <div className="mc-camera-controls">
    <label>Camera device
      <select value={devices.some(d => d.deviceId === info.deviceId) ? info.deviceId : ""} disabled={busy || !canSwitch || !devices.length} onChange={e => { if (e.target.value) onSwitch({ deviceId: e.target.value }); }}>
        <option value="" disabled>Choose camera</option>
        {devices.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Camera ${i+1}`}</option>)}
      </select>
    </label>
    <div className="mc-camera-switch-buttons">
      <button type="button" disabled={busy || !canSwitch || (!alternatives.length && !["user", "environment"].includes(facing))} onClick={flip}>Flip camera</button>
      <button type="button" disabled={busy || !canSwitch || facing === "user"} onClick={() => onSwitch({ facingMode: "user" })}>Front</button>
      <button type="button" disabled={busy || !canSwitch || facing === "environment"} onClick={() => onSwitch({ facingMode: "environment" })}>Back</button>
    </div>
    {cameraOff && <p>Switching may briefly access the camera; video stays off for the other user.</p>}
    {busy && <p role="status">Switching camera…</p>}
    {error && <p className="mc-call-output-error" role="status">{error}</p>}
  </div>;
}
// Separate component: stats updates do not re-render the chat or call surfaces.
function VideoQualityControls({ peer, cameraVersion, cameraOff, mini }) {
  const [mode, setMode] = useState("auto");
  const [sample, setSample] = useState(null);
  const controller = useRef(null);
  useEffect(() => {
    if (!peer) return;
    const monitor = monitorVideoQuality(peer, setSample);
    controller.current = monitor;
    return () => { monitor.stop(); controller.current = null; };
  }, [peer]);
  useEffect(() => { controller.current?.setMode(mode); }, [mode, peer]);
  useEffect(() => { controller.current?.refresh(); }, [cameraVersion, cameraOff]);
  const network = sample?.network || "unknown";
  const label = {good:"Good", fair:"Fair", poor:"Weak", unknown:"Measuring / unavailable"}[network];
  const stats = sample?.stats;
  const target = VIDEO_PROFILES[mode === "auto" ? (sample?.target || "sd") : mode];
  const status = {applied:"Quality limits set", partial:"Bitrate limit set; other limits may be unsupported", unsupported:"Browser controls unavailable; built-in adaptation active", unavailable:"Waiting for video encoder", waiting:"Waiting for connection", "camera-off":"Camera off"}[sample?.mode === mode ? sample.result : "waiting"];
  return <div className="mc-video-quality" data-network={network}>
    <div className="mc-quality-summary"><span className="mc-quality-dot" aria-hidden="true"/> <span>Network: {label}</span>{!mini && <span className="mc-quality-target">{mode === "auto" ? "Auto" : target.label}</span>}</div>
    {!mini && <details className="mc-quality-details"><summary>Video quality &amp; connection details</summary>
      <p className="mc-connection-path">Connection: <strong>{stats?.route === "relay" ? "TURN relay" : stats?.route === "direct" ? "Direct (peer-to-peer)" : "Not verified"}</strong></p>
      <label>Outgoing video quality<select value={mode} onChange={e=>{setMode(e.target.value); controller.current?.setMode(e.target.value);}}>
        <option value="auto">Auto (recommended)</option><option value="hd">HD · up to 720p</option><option value="sd">SD · up to 360p</option><option value="low">Low internet · up to 180p</option>
      </select></label>
      <p>Target: {target.label} · {target.fps} fps · {Math.round(target.bitrate / 1000)} kbps max video</p>
      <p role="status">{status}</p>
      <p>RTT: {stats?.rttMs != null ? `${Math.round(stats.rttMs)} ms` : "—"} · Loss: {stats?.loss != null ? `${(stats.loss * 100).toFixed(1)}%` : "—"}</p>
      {stats?.width > 0 && stats?.height > 0 && !cameraOff && <p>Reported outgoing frame: {stats.width} × {stats.height}{stats.fps != null ? ` · ${Math.round(stats.fps)} fps` : ""}</p>}
      <p className="mc-quality-note">Estimated network quality; actual resolution and speed depend on your browser and connection.</p>
    </details>}
  </div>;
}
const endLabels = {
  rejected: "Call declined", missed: "No answer", busy: "User is busy",
  cancelled: "Call cancelled", completed: "Call ended", failed: "Call disconnected",
};

// Output routing is optional: the operating system remains in control when unsupported.
const outputOptions = async (devices, sinkId = "") => {
  const options = [{ id: "", label: "System default" }];
  const list = await devices.enumerateDevices();
  for (const device of list) {
    if (device.kind !== "audiooutput" || !device.deviceId || device.deviceId === "default" || options.some(item => item.id === device.deviceId)) continue;
    options.push({ id: device.deviceId, label: device.label || `Audio output ${options.length}` });
  }
  if (sinkId && !options.some(item => item.id === sinkId)) options.push({ id: sinkId, label: "Current output" });
  return options;
};

function AudioOutputControls({ audio }) {
  const devices = navigator.mediaDevices;
  const supported = !!(window.isSecureContext && audio && typeof audio.setSinkId === "function");
  const canPick = supported && typeof devices?.selectAudioOutput === "function";
  const [options, setOptions] = useState([{ id: "", label: "System default" }]);
  const [selected, setSelected] = useState(() => audio?.sinkId || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const life = useRef(null);
  const operation = useRef(null);
  useEffect(() => {
    const marker = {};
    life.current = marker;
    let revision = 0;
    const refresh = async () => {
      const seq = ++revision;
      try {
        if (!supported || typeof devices?.enumerateDevices !== "function") return;
        const list = await outputOptions(devices, audio.sinkId || "");
        if (life.current === marker && seq === revision) {
          setOptions(list);
          setSelected(audio.sinkId || "");
        }
      } catch { /* Default output remains usable when enumeration is denied. */ }
    };
    refresh();
    if (supported) devices?.addEventListener?.("devicechange", refresh);
    return () => {
      if (life.current === marker) life.current = null;
      if (supported) devices?.removeEventListener?.("devicechange", refresh);
    };
  }, [audio, devices, supported]);
  const changeOutput = async (id, pick = false) => {
    const marker = life.current;
    if (!marker || !supported || operation.current) return;
    const token = {};
    operation.current = token;
    setBusy(true);
    setError("");
    try {
      // Called from a real click; permission prompts require user activation.
      const deviceId = pick ? (await devices.selectAudioOutput()).deviceId : id;
      if (life.current !== marker) return;
      await audio.setSinkId(deviceId);
      if (life.current !== marker) return;
      const actual = audio.sinkId || "";
      setSelected(actual);
      setOptions(old => old.some(item => item.id === actual) ? old : [...old, { id: actual, label: "Selected output" }]);
      if (typeof devices?.enumerateDevices === "function") {
        try {
          const list = await outputOptions(devices, actual);
          if (life.current === marker) setOptions(list);
        } catch { /* The selected output still works. */ }
      }
    } catch (err) {
      if (life.current === marker) setError(err?.name === "NotAllowedError" ? "Audio output permission denied. Use your system sound settings." : "Could not switch output. Check your device or system sound settings.");
    } finally {
      if (operation.current === token) operation.current = null;
      if (life.current === marker) setBusy(false);
    }
  };
  if (!supported) return <p className="mc-call-output-hint">Use your phone or computer sound settings to switch speaker or headphones.</p>;
  return <div className="mc-call-output">
    <label>Audio output
      <select value={selected} disabled={busy} onChange={event => changeOutput(event.target.value)}>
        {options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select>
    </label>
    {canPick && <button type="button" className="mc-call-output-pick" disabled={busy} onClick={() => changeOutput("", true)}>Choose audio device</button>}
    {busy && <p role="status">Switching audio output…</p>}
    {error && <p role="status" className="mc-call-output-error">{error}</p>}
    <p className="mc-call-output-hint">Available devices depend on browser permission. System default uses your current sound settings.</p>
  </div>;
}

// Separate component: ticking never re-renders the peer or the audio output controls.
function CallDuration({ connectedAt }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const update = () => setNow(performance.now());
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [connectedAt]);
  return <p className="mc-call-duration" aria-label="Call duration">{formatCallDuration(now - connectedAt)}</p>;
}

const VoiceCall = forwardRef(function VoiceCall({ socket, userId }, ref) {
  const [view, setView] = useState(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [displayMode, setDisplayMode] = useState("normal");
  const [miniSide, setMiniSide] = useState("right");
  const [notice, setNotice] = useState("");
  const [muted, setMuted] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [soundsReady, setSoundsReady] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [remoteCameraOff, setRemoteCameraOff] = useState(false);
  const [cameraSync, setCameraSync] = useState("idle");
  const [cameraInfo, setCameraInfo] = useState({});
  const [cameraSwitching, setCameraSwitching] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [cameraVersion, setCameraVersion] = useState(0);
  const [localVideo, setLocalVideo] = useState(null);
  const [remoteVideo, setRemoteVideo] = useState(null);
  const audioRef = useRef(null);
  const [audioEl, setAudioEl] = useState(null);
  const setAudioRef = useCallback(el => {
    audioRef.current = el;
    setAudioEl(el);
  }, []);
  const actions = useRef({});
  useImperativeHandle(ref, () => ({ start: (person, callType = "voice") => actions.current.start?.(person, callType) }), []);

  useEffect(() => {
    if (!socket || !userId) { actions.current = {}; return; }
    let live = true;
    const resetTimer = setTimeout(() => {
      if (!live || session) return;
      setView(null);
      setDisplayMode("normal");
      setMuted(false);
      setAudioBlocked(false);
      setNotice("");
      setSoundsReady(false);
      setLocalVideo(null);
      setRemoteVideo(null);
      setCameraOff(false);
      setRemoteCameraOff(false);
      setCameraSync("idle");
      setCameraInfo({}); setCameraSwitching(false); setCameraError(""); setCameraVersion(0);
    }, 0);
    const sounds = createCallSounds(ready => { if (live) setSoundsReady(!!ready); });
    // Unlock audio on an actual interaction with Man Chat. Never play until ringing.
    const unlockSounds = () => sounds.enable();
    document.addEventListener("click", unlockSounds, true);
    document.addEventListener("keydown", unlockSounds, true);
    let session = null;
    let noticeTimer;
    let startPending = null;
    let acceptPending = null;
    const abandoned = new Set();
    const rememberAbandoned = (id) => {
      if (!id) return;
      abandoned.add(String(id));
      if (abandoned.size > 64) abandoned.delete(abandoned.values().next().value);
    };
    const isCurrent = (s) => live && session === s;
    const publish = (s, phase) => {
      if (!isCurrent(s)) return;
      s.phase = phase;
      sounds.setMode(phase === "incoming" || phase === "ringing" ? phase : null);
      setView({ qualityPeer: s.peer?.peer || null, phase, name: s.name, direction: s.direction, connectedAt: s.connectedAt, callType: s.callType, upgradeSupported: !!s.upgradeSupported, upgrade: s.upgrade ? {phase:s.upgrade.phase} : null, upgradeMessage: s.upgradeMessage || "" });
    };
    const notify = (message) => {
      if (!live) return;
      clearTimeout(noticeTimer);
      setNotice(message || "");
      if (message) noticeTimer = setTimeout(() => live && setNotice(""), 6000);
    };
    const request = (event, data) => new Promise((resolve, reject) => {
      if (!socket.connected) { reject(new Error("Not connected to Man Chat")); return; }
      socket.timeout(8000).emit(event, data, (error, response) => {
        if (error) reject(new Error("Call request timed out"));
        else if (!response?.success) reject(new Error(response?.message || "Call request failed"));
        else resolve(response);
      });
    });
    // The backend tracks capabilities per socket ID; refresh after reconnect.
    const registerVideo = async () => {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection !== "function") {
        throw new Error("Video calling requires a supported browser on HTTPS or localhost");
      }
      const connectionId = socket.id;
      const response = await request("call_capabilities", { video: true, upgrade: typeof RTCPeerConnection.prototype?.addTransceiver === "function" });
      if (!live || !socket.connected || socket.id !== connectionId || response.video !== true) throw new Error("Video calling unavailable. Reconnect and try again.");
    };
    const connected = () => { registerVideo().catch(() => {}); };
    const bestEffortEnd = (id) => {
      if (id && socket.connected) request("call_end", { callId: id }).catch(() => {});
    };
    const reset = (s, message = "") => {
      if (session !== s) return;
      session = null;
      sounds.setMode(null);
      clearTimeout(s.connectTimer);
      clearTimeout(s.ringTimer);
      clearTimeout(s.disconnectTimer);
      s.early.length = 0;
      s.unwatchMic?.();
      s.mediaAbort?.abort();
      s.upgrade?.abort?.abort();
      stopMediaStream(s.upgrade?.capture);
      try { s.peer?.close(); } catch (error) { console.warn("Call cleanup:", error); }
      stopMediaStream(s.stream);
      if (audioRef.current) { audioRef.current.pause(); audioRef.current.srcObject = null; }
      if (live) { setView(null); setDisplayMode("normal"); setMuted(false); setAudioBlocked(false); setLocalVideo(null); setRemoteVideo(null); setCameraOff(false); setRemoteCameraOff(false); setCameraSync("idle"); setCameraInfo({}); setCameraSwitching(false); setCameraError(""); setCameraVersion(0); notify(message); }
    };
    const matches = (s, data) => !!s && !!data?.callId && (s.callType === callTypeOf(data) || (s.id && s.upgradeSupported && String(data.callId) === s.id)) && (s.id
      ? s.id === String(data.callId)
      : s.direction === "outgoing" && ["dialing", "ringing"].includes(s.phase) && idOf(data.callerId) === userId && idOf(data.receiverId) === s.otherId);
    const attachAudio = (s, stream) => {
      if (!isCurrent(s) || !audioRef.current) return;
      const audio = audioRef.current;
      audio.srcObject = stream;
      audio.play().then(() => { if (isCurrent(s)) setAudioBlocked(false); })
        .catch(() => { if (isCurrent(s)) setAudioBlocked(true); });
    };
    const failCall = (s, error) => {
      if (!isCurrent(s)) return;
      rememberAbandoned(s.id);
      bestEffortEnd(s.id);
      reset(s, error?.message || "Voice connection failed");
    };
    const acquireMedia = s => {
      if (s.callType === "voice") return getMicrophoneStream();
      s.mediaAbort = new AbortController();
      return getVideoStream({ signal: s.mediaAbort.signal });
    };
    const prepareMic = (s, stream) => {
      s.stream = stream;
      const audioTracks = stream.getAudioTracks();
      const videoTracks = s.callType === "video" ? stream.getVideoTracks() : [];
      const tracks = [...audioTracks, ...videoTracks];
      if (!audioTracks.some(track => track.readyState === "live")) throw new Error("Microphone is unavailable");
      if (s.callType === "video" && !videoTracks.some(track => track.readyState === "live")) throw new Error("Camera is unavailable");
      const ended = () => {
        if (!isCurrent(s)) return;
        if (!audioTracks.some(track => track.readyState === "live")) failCall(s, new Error("Microphone disconnected. Please start a new call."));
        else if (s.callType === "video" && !s.cameraSwitching && !stream.getVideoTracks().some(track => track.readyState === "live")) failCall(s, new Error("Camera disconnected. Please start a new call."));
      };
      s.watchTracks = () => {
        s.unwatchMic?.();
        const current = stream.getTracks();
        current.forEach(track => track.addEventListener("ended", ended));
        s.unwatchMic = () => current.forEach(track => track.removeEventListener("ended", ended));
      };
      tracks.forEach(track => { track.enabled = false; });
      s.watchTracks();
    };
    const setupPeer = async (s) => {
      if (!isCurrent(s) || s.peer || s.setupPending || s.phase === "ending") return;
      clearTimeout(s.ringTimer);
      if (!s.stream || !s.id) { failCall(s, new Error("Microphone or call ID unavailable")); return; }
      s.setupPending = true;
      publish(s, "connecting");
      try {
        // Keep microphone tracks disabled while fetching call-scoped credentials.
        const config = await request("call_ice_config", { callId: s.id });
        if (!isCurrent(s)) return;
        if (!Array.isArray(config.iceServers) || !config.iceServers.length || !["all", "relay"].includes(config.iceTransportPolicy)) throw new Error("Invalid voice relay configuration");
        s.stream.getAudioTracks().forEach(track => { track.enabled = !s.muted; });
        if (s.callType === "video") s.stream.getVideoTracks().forEach(track => { track.enabled = true; });
        const createPeer = s.callType === "video" || s.upgradeSupported ? createVideoPeer : createVoicePeer;
        s.peer = createPeer({
          socket, callId: s.id, upgradeVoice: s.callType === "voice" && s.upgradeSupported, isCaller: s.direction === "outgoing", localStream: s.stream,
          iceServers: config.iceServers, iceTransportPolicy: config.iceTransportPolicy,
          onRemoteStream: stream => {
            if (!isCurrent(s)) return;
            if (s.callType === "voice" && !s.upgradeSupported) { attachAudio(s, stream); return; }
            if (s.callType === "video" && stream.getVideoTracks().length) setRemoteVideo(stream);
            // Keep speaker routing on the existing audio element; videos stay muted.
            if (stream.getAudioTracks().length && !s.remoteAudio) {
              s.remoteAudio = new MediaStream(stream.getAudioTracks());
              attachAudio(s, s.remoteAudio);
            }
          },
          onConnectionState: state => {
            if (!isCurrent(s)) return;
            clearTimeout(s.disconnectTimer);
            if (state === "connected") {
              clearTimeout(s.connectTimer);
              if (s.connectedAt == null) s.connectedAt = performance.now();
              publish(s, "connected");
            }
            if (state === "disconnected") {
              publish(s, "connecting");
              s.disconnectTimer = setTimeout(() => failCall(s, new Error("Audio connection lost")), 8000);
            }
            if (state === "failed" || state === "closed") failCall(s, new Error("Audio connection failed"));
          },
          onError: error => failCall(s, error),
        });
        if (s.callType === "video") { setLocalVideo(s.stream); setCameraInfo(s.stream.getVideoTracks()[0]?.getSettings?.() || {}); }
        s.connectTimer = setTimeout(() => failCall(s, new Error("Audio connection timed out. TURN may be needed.")), 25000);
        for (const data of s.early.splice(0)) s.peer.handleSignal(data).catch(error => failCall(s, error));
        if (s.direction === "outgoing") s.peer.startOffer().catch(error => failCall(s, error));
      } catch (error) { failCall(s, error); }
      finally { s.setupPending = false; }
    };
    const armRingDeadline = (s) => {
      if (s.ringTimer || s.peer || s.setupPending) return;
      s.ringTimer = setTimeout(() => {
        if (!isCurrent(s) || s.peer || s.setupPending) return;
        rememberAbandoned(s.id);
        if (s.direction === "incoming") {
          if (acceptPending === s) request("call_reject", { callId: s.id }).catch(() => {});
        } else bestEffortEnd(s.id);
        reset(s, "Call no longer available");
      }, 40000);
    };
    const makeSession = (direction, otherId, name, id = "", callType = "voice") => ({ direction, otherId, name: name || "Contact", id, callType, phase: "", stream: null, peer: null, early: [], muted: false, cameraOff: false, cameraRevision: 0, cameraSyncPending: false, connectedAt: null });
    const start = async (person, callType = "voice") => {
      if (!["voice", "video"].includes(callType)) return;
      if (!live || session || startPending || acceptPending) return;
      if (!socket.connected) { notify("Not connected. Try again when online."); return; }
      const otherId = idOf(person);
      if (!otherId || otherId === userId) return;
      sounds.enable();
      notify("");
      const s = session = makeSession("outgoing", otherId, person.name, "", callType);
      publish(s, "preparing");
      try {
        if (s.callType === "video") await registerVideo();
        else if (typeof RTCPeerConnection.prototype?.addTransceiver === "function") await registerVideo().catch(() => {});
        if (!isCurrent(s)) return;
        const stream = await acquireMedia(s);
        if (!isCurrent(s)) { stopMediaStream(stream); return; }
        prepareMic(s, stream);
        publish(s, "dialing");
        startPending = s;
        const response = await request("call_start", { receiverId: otherId, callType: s.callType });
        if (!isCurrent(s)) { if (response.status === "ringing" || response.status === "accepted") bestEffortEnd(response.callId); return; }
        s.id = String(response.callId || s.id || "");
        if (response.status === "ringing") { if (s.phase === "dialing") publish(s, "ringing"); if (!s.peer) armRingDeadline(s); }
        else if (response.status === "accepted") { s.upgradeSupported = response.upgradeSupported === true; setupPeer(s); }
        else reset(s, endLabels[response.status] || "Call unavailable");
      } catch (error) { if (isCurrent(s)) failCall(s, error); }
      finally { if (startPending === s) startPending = null; }
    };
    const incoming = (data) => {
      if (!live || idOf(data?.receiverId) !== userId || !data.callId) return;
      if (session || startPending || acceptPending) return; // Do not reject on behalf of another tab.
      notify("");
      const s = session = makeSession("incoming", idOf(data.callerId), data.callerName, String(data.callId), callTypeOf(data));
      publish(s, "incoming");
      armRingDeadline(s);
    };
    const ringing = (data) => {
      const s = session;
      if (!matches(s, data) || s.direction !== "outgoing") {
        if (idOf(data?.callerId) === userId && data?.callId && !s) {
          rememberAbandoned(data.callId); bestEffortEnd(data.callId);
        }
        return;
      }
      s.id = String(data.callId);
      if (s.phase === "dialing") publish(s, "ringing");
      armRingDeadline(s);
    };
    const accepted = (data) => {
      const s = session;
      if (abandoned.has(String(data?.callId))) { bestEffortEnd(data.callId); return; }
      if (!matches(s, data)) return;
      if (s.direction === "incoming" && s.phase !== "accepting" && !s.peer) return;
      s.id = String(data.callId);
      s.upgradeSupported = data.upgradeSupported === true;
      setupPeer(s);
    };
    const signal = (data) => {
      const s = session;
      if (!s?.id || String(data?.callId) !== s.id || idOf(data.senderId) !== s.otherId || (callTypeOf(data) !== s.callType && !s.upgradeSupported)) return;
      if (s.peer) s.peer.handleSignal(data).catch(error => failCall(s, error));
      else if (s.early.length < 256) s.early.push(data);
      else failCall(s, new Error("Too many queued call signals"));
    };
    const ended = (data) => { abandoned.delete(String(data?.callId)); const s = session; if (matches(s, data)) reset(s, endLabels[data.status] || "Call ended"); };
    const elsewhere = (data) => { const s = session; if (s?.id && s.id === String(data?.callId)) reset(s, "Call answered on another device"); };
    const disconnected = () => { if (session) reset(session, "Connection lost"); };
    const accept = async () => {
      const s = session;
      if (!s || s.phase !== "incoming") return;
      publish(s, "accepting");
      try {
        const stream = await acquireMedia(s);
        if (!isCurrent(s)) { stopMediaStream(stream); return; }
        prepareMic(s, stream);
        acceptPending = s;
        const response = await request("call_accept", { callId: s.id });
        if (!isCurrent(s)) { if (response.status === "accepted") bestEffortEnd(s.id); return; }
        s.upgradeSupported = response.upgradeSupported === true || !!s.upgradeSupported;
        setupPeer(s);
      } catch (error) {
        if (!isCurrent(s)) return;
        if (!s.peer && s.phase === "accepting") { rememberAbandoned(s.id); }
        if (!s.peer && s.phase === "accepting") request("call_reject", { callId: s.id }).catch(() => {});
        failCall(s, error);
      } finally { if (acceptPending === s) acceptPending = null; }
    };
    const end = () => {
      const s = session;
      if (!s) return;
      const reject = s.direction === "incoming" && ["incoming", "accepting"].includes(s.phase) && !s.peer;
      const id = s.id;
      // Stop audio synchronously; never wait for a network acknowledgment.
      if (id) rememberAbandoned(id);
      reset(s, reject ? "Call declined" : s.peer ? "Call ended" : "Call cancelled");
      if (!id) return;
      request(reject ? "call_reject" : "call_end", { callId: id }).catch(() => {
        if (reject && acceptPending === s) bestEffortEnd(id);
      });
    };
    const toggleMute = () => {
      const s = session;
      if (!s?.peer) return;
      const next = !s.muted;
      try {
        s.peer.setMuted(next);
        s.muted = next;
        setMuted(next);
      } catch (error) { failCall(s, error); }
    };
    // Do not wait for the network before disabling the local camera. Serialize
    // state notifications and coalesce changes while an acknowledgement is pending.
    const syncCamera = async s => {
      if (!isCurrent(s) || s.cameraSyncPending || !s.peer || s.callType !== "video") return;
      s.cameraSyncPending = true;
      const revision = s.cameraRevision;
      setCameraSync("pending");
      try {
        await request("call_camera_state", { callId: s.id, enabled: !s.cameraOff });
        if (isCurrent(s)) setCameraSync("idle");
      } catch {
        if (isCurrent(s)) setCameraSync("error");
      } finally {
        s.cameraSyncPending = false;
        if (isCurrent(s) && s.cameraRevision !== revision) syncCamera(s);
      }
    };
    const toggleCamera = () => {
      const s = session;
      if (!s?.peer || s.cameraSwitching || s.callType !== "video" || !["connecting", "connected"].includes(s.phase)) return;
      if (!s.stream.getVideoTracks().some(t => t.readyState === "live")) { setCameraError("Choose an available camera first."); return; }
      const next = !s.cameraOff;
      try {
        s.peer.setCameraEnabled(!next);
        s.cameraOff = next;
        s.cameraRevision++;
        setCameraOff(next);
        syncCamera(s);
      } catch (error) { failCall(s, error); }
    };
    const switchCamera = async target => {
      const s = session;
      if (!s?.peer || s.callType !== "video" || s.phase !== "connected" || s.cameraSwitching) return;
      s.cameraSwitching = true;
      setCameraSwitching(true); setCameraError("");
      try {
        await s.peer.switchCamera({ ...target, enabled: !s.cameraOff });
      } catch (error) {
        if (isCurrent(s)) setCameraError(error?.message || "Unable to switch camera");
      } finally {
        s.cameraSwitching = false;
        if (isCurrent(s)) {
          s.watchTracks?.();
          const track = s.stream.getVideoTracks().find(t => t.readyState === "live");
          setCameraInfo(track?.getSettings?.() || {});
          setCameraVersion(v => v + 1);
          if (!track) { s.cameraOff = true; setCameraOff(true); s.cameraRevision++; syncCamera(s); }
          setCameraSwitching(false);
        }
      }
    };
    // Upgrade consent is owned by the existing selected sockets, not by another tab.
    const upgradeSession = data => {
      const s = session;
      return s?.id && s.id === String(data?.callId) && s.upgradeSupported && s.callType === "voice" ? s : null;
    };
    const clearUpgrade = (s, message) => {
      const u = s.upgrade;
      s.upgrade = null;
      u?.abort?.abort();
      stopMediaStream(u?.capture);
      s.peer?.discardUpgrade?.();
      s.upgradeMessage = message || "";
      publish(s, s.phase);
    };
    const requestUpgrade = async () => {
      const s = session;
      if (!s || s.phase !== "connected" || !s.upgradeSupported || s.upgrade || s.callType !== "voice") return;
      if (!s.peer?.canUpgrade?.()) { s.upgradeMessage = "Video upgrade is not supported by this connection."; publish(s,s.phase); return; }
      s.upgrade = {phase:"requesting"}; s.upgradeMessage=""; publish(s,s.phase);
      try { await request("call_upgrade_request",{callId:s.id}); }
      catch (e) { if (isCurrent(s) && s.upgrade?.phase === "requesting") clearUpgrade(s,e.message); }
    };
    const upgradeRequested = data => {
      const s = upgradeSession(data);
      if (!s || typeof data.upgradeId !== "string" || ![userId,s.otherId].includes(idOf(data.requesterId))) return;
      if (s.upgrade?.id) return;
      s.upgrade = {id:data.upgradeId, phase:idOf(data.requesterId) === userId ? "waiting" : "incoming"};
      s.upgradeMessage=""; publish(s,s.phase);
    };
    const respondUpgrade = async accept => {
      const s=session, u=s?.upgrade;
      if (!u?.id || u.phase !== "incoming") return;
      if (accept && !s.peer?.canUpgrade?.()) { accept=false; }
      u.phase="responding"; publish(s,s.phase);
      try { await request("call_upgrade_response",{callId:s.id,upgradeId:u.id,accept}); }
      catch(e) { if (isCurrent(s) && s.upgrade===u && u.phase==="responding") { u.phase="incoming"; s.upgradeMessage=e.message; publish(s,s.phase); } }
    };
    const cancelVideoUpgrade = async () => {
      const s=session,u=s?.upgrade;
      if (!u?.id || u.phase === "ready" || u.phase === "cancelling") return;
      u.phase="cancelling"; u.abort?.abort(); stopMediaStream(u.capture); s.peer?.discardUpgrade?.(); publish(s,s.phase);
      try { await request("call_upgrade_cancel",{callId:s.id,upgradeId:u.id}); }
      catch(e) { if (isCurrent(s) && s.upgrade===u) { s.upgradeMessage=e.message; publish(s,s.phase); } }
    };
    const upgradePrepare = async data => {
      const s=upgradeSession(data),u=s?.upgrade;
      if (!u || u.id!==data.upgradeId || !["waiting","responding"].includes(u.phase)) return;
      u.phase="preparing"; u.abort=new AbortController(); publish(s,s.phase);
      const current=()=>isCurrent(s)&&s.upgrade===u&&!u.abort.signal.aborted;
      try {
        if (!s.peer?.canUpgrade?.()) throw new Error("Video upgrade is not supported by this connection");
        const capture=await getVideoStream({audio:false,signal:u.abort.signal});
        if (!current()) { stopMediaStream(capture); return; }
        u.capture=capture;
        await s.peer.stageUpgrade(capture.getVideoTracks()[0]);
        if (!current()) { stopMediaStream(capture); return; }
        u.phase="ready"; publish(s,s.phase);
        await request("call_upgrade_ready",{callId:s.id,upgradeId:u.id});
      } catch(e) {
        if (!current()) return;
        // A lost ready ACK can race a successful commit. Keep staged media disabled
        // until the authoritative commit/cancel event (or the call ends).
        if (u.phase !== "ready") { stopMediaStream(u.capture); s.peer?.discardUpgrade?.(); }
        s.upgradeMessage=e.message; publish(s,s.phase);
        request("call_upgrade_cancel",{callId:s.id,upgradeId:u.id}).catch(()=>{});
      }
    };
    const upgradeCancelled = data => {
      const s=upgradeSession(data);
      if (s?.upgrade?.id && s.upgrade.id === data?.upgradeId) clearUpgrade(s,data.reason || "Video request cancelled; voice continues");
    };
    const upgradeCommitted = data => {
      const s=upgradeSession(data),u=s?.upgrade;
      if (!u || u.id!==data.upgradeId || u.phase!=="ready") {
        if(s) failCall(s,new Error("Video upgrade could not be synchronized"));
        return;
      }
      try {
        s.peer.commitUpgrade(); s.upgrade=null; s.upgradeMessage=""; s.callType="video";
        s.watchTracks?.(); setLocalVideo(s.stream); setRemoteVideo(s.peer.getRemoteStream());
        setCameraInfo(s.stream.getVideoTracks()[0]?.getSettings?.()||{});
        setCameraOff(false); setRemoteCameraOff(false); setCameraVersion(v=>v+1); publish(s,s.phase);
      } catch(e) { failCall(s,e); }
    };
    const cameraState = data => {
      const s = session;
      if (!s?.id || s.callType !== "video" || data?.callType !== "video" ||
          String(data.callId) !== s.id || idOf(data.senderId) !== s.otherId ||
          typeof data.enabled !== "boolean" || !["connecting", "connected"].includes(s.phase)) return;
      setRemoteCameraOff(!data.enabled);
    };
    actions.current = { start, accept, end, requestUpgrade, respondUpgrade, cancelVideoUpgrade, toggleMute, toggleCamera, switchCamera, retryCamera: () => { if (session) syncCamera(session); }, enableSounds: unlockSounds };
    const listeners = { call_incoming: incoming, call_ringing: ringing, call_accepted: accepted,
      call_signal: signal, call_upgrade_requested: upgradeRequested, call_upgrade_prepare: upgradePrepare, call_upgrade_cancelled: upgradeCancelled, call_upgrade_committed: upgradeCommitted, call_camera_state: cameraState, call_ended: ended, call_answered_elsewhere: elsewhere, disconnect: disconnected, connect: connected };
    Object.entries(listeners).forEach(([event, handler]) => socket.on(event, handler));
    if (socket.connected) connected();
    return () => {
      live = false;
      clearTimeout(resetTimer);
      clearTimeout(noticeTimer);
      if (session) { bestEffortEnd(session.id); reset(session); }
      Object.entries(listeners).forEach(([event, handler]) => socket.off(event, handler));
      document.removeEventListener("click", unlockSounds, true);
      document.removeEventListener("keydown", unlockSounds, true);
      sounds.dispose();
      actions.current = {};
    };
  }, [socket, userId]);

  // Layout changes never touch the session, tracks, or Socket.IO connection.
  const canResize = view?.callType === "video" && ["connecting", "connected"].includes(view.phase);
  const mode = canResize ? displayMode : "normal";
  const isVideo = view?.callType === "video";
  const showOptions = canResize && optionsOpen;
  useEffect(() => {
    if (mode !== "full") return;
    const escape = event => {
      if (event.key === "Escape" && !event.defaultPrevented) setDisplayMode("normal");
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [mode]);

  return <>
    <audio ref={setAudioRef} autoPlay playsInline />
    {notice && !view && <div className="mc-call-notice" role="status">{notice}<button type="button" aria-label="Dismiss" onClick={() => setNotice("")}>×</button></div>}
    {view && createPortal(<div className={`mc-call-overlay mc-call-mode-${mode}${isVideo ? " mc-wa-video-overlay" : ""}${mode === "mini" ? ` mc-call-mini-${miniSide}` : ""}`} role="dialog" aria-modal={mode === "mini" ? undefined : true} aria-label={view.callType === "video" ? "Video call" : "Voice call"}>
      <section className={`mc-call-card${view.callType === "video" ? " mc-video-card" : ""}`} data-phase={view.phase}>
        <div className="mc-call-topbar">
          <p className="mc-call-kicker">MAN CHAT · {view.callType === "video" ? "VIDEO" : "VOICE"} CALL</p>
          {canResize && <div className="mc-call-window-controls" role="group" aria-label="Video window controls">
            {mode === "mini" ? <>
              <button type="button" onClick={() => setMiniSide(side => side === "right" ? "left" : "right")} aria-label="Move floating video to other corner">Move</button>
              <button type="button" onClick={() => setDisplayMode("normal")}>Restore</button>
            </> : <>
              <button type="button" onClick={() => setDisplayMode("mini")} aria-label="Minimize video call">Minimize</button>
              <button type="button" onClick={() => setDisplayMode(mode === "full" ? "normal" : "full")}>{mode === "full" ? "Exit full screen" : "Full screen"}</button>
            </>}
          </div>}
        </div>
        {view.callType === "video" && ["connecting", "connected"].includes(view.phase) ? <>
          <div className="mc-video-heading">
            <div className="mc-video-contact"><h2>{view.name}</h2><p role="status" className="mc-call-state">{videoLabels[view.phase]}</p></div>
            {view.connectedAt != null && <CallDuration connectedAt={view.connectedAt} />}
          </div>
          <div className="mc-video-stage">
            <VideoSurface stream={remoteVideo} label={view.name} cameraOff={remoteCameraOff} />
            <VideoSurface stream={localVideo} label="You" local cameraOff={cameraOff} cameraVersion={cameraVersion} />
          </div>
        </> : <>
          <div className="mc-call-avatar" aria-hidden="true">{view.name.slice(0, 1).toUpperCase()}</div>
          <h2>{view.name}</h2><p role="status" className="mc-call-state">{(view.callType === "video" ? videoLabels : labels)[view.phase]}</p>
          {view.connectedAt != null && <CallDuration connectedAt={view.connectedAt} />}
        </>}
        {["incoming", "ringing"].includes(view.phase) && !soundsReady && <div className="mc-call-sound-hint">
          <button type="button" className="mc-call-enable" onClick={() => actions.current.enableSounds?.()}>Enable call sounds</button>
          <p>Call tones may need browser interaction or sound permission.</p>
        </div>}
        {view.callType === "voice" && view.phase === "connected" && view.upgradeSupported && <div className="mc-upgrade" role="group" aria-label="Upgrade to video call">
          {!view.upgrade && <button type="button" className="mc-call-enable" onClick={()=>actions.current.requestUpgrade?.()}>Switch to video</button>}
          {view.upgrade?.phase === "incoming" && <><p role="status">{view.name} wants to switch to video. Allow your camera?</p><div className="mc-upgrade-actions"><button type="button" className="mc-call-accept" onClick={()=>actions.current.respondUpgrade?.(true)}>Accept video</button><button type="button" className="mc-call-end" onClick={()=>actions.current.respondUpgrade?.(false)}>Keep voice</button></div></>}
          {view.upgrade && view.upgrade.phase !== "incoming" && <><p role="status">{({requesting:"Sending video request…",waiting:"Waiting for consent…",responding:"Responding…",preparing:"Preparing camera…",ready:"Waiting for both cameras…",cancelling:"Cancelling video upgrade…"})[view.upgrade.phase]}</p>{["waiting","preparing"].includes(view.upgrade.phase) && <button type="button" className="mc-call-enable" onClick={()=>actions.current.cancelVideoUpgrade?.()}>Cancel video request</button>}</>}
          {view.upgradeMessage && <p role="status">{view.upgradeMessage}</p>}
        </div>}
        {audioBlocked && <button type="button" className="mc-call-enable" onClick={() => audioRef.current?.play().then(() => setAudioBlocked(false)).catch(() => setAudioBlocked(true))}>Enable call audio</button>}
        <div className="mc-call-actions">
          {view.phase === "incoming" && <button type="button" className="mc-call-accept" onClick={() => actions.current.accept?.()}>{view.callType === "video" ? <CallControlLabel icon="video">Accept</CallControlLabel> : "📞 Accept"}</button>}
          {["connecting", "connected"].includes(view.phase) && <button type="button" className="mc-call-mute" aria-pressed={muted} onClick={() => actions.current.toggleMute?.()}>{isVideo ? <CallControlLabel icon={muted ? "micOff" : "mic"}>{muted ? "Unmute" : "Mute"}</CallControlLabel> : (muted ? "Unmute mic" : "Mute mic")}</button>}
          {view.callType === "video" && ["connecting", "connected"].includes(view.phase) && <button type="button" className="mc-call-camera" aria-pressed={cameraOff} disabled={!localVideo || cameraSwitching} onClick={() => actions.current.toggleCamera?.()}><CallControlLabel icon={cameraOff ? "videoOff" : "video"}>{cameraOff ? "Camera on" : "Camera off"}</CallControlLabel></button>}
          {isVideo && view.phase === "connected" && mode !== "mini" && <button type="button" className="mc-call-flip" disabled={cameraSwitching || !localVideo} onClick={() => {
            const facing = cameraInfo.facingMode;
            if (facing === "user" || facing === "environment") actions.current.switchCamera?.({ facingMode: facing === "user" ? "environment" : "user" });
            else setOptionsOpen(true);
          }}><CallControlLabel icon="flip">Flip</CallControlLabel></button>}
          <button type="button" className="mc-call-end" disabled={view.phase === "ending"} onClick={() => actions.current.end?.()}>{isVideo ? <CallControlLabel icon="end">{view.phase === "incoming" ? "Decline" : ["preparing", "dialing", "ringing", "accepting"].includes(view.phase) ? "Cancel" : "End call"}</CallControlLabel> : (view.phase === "incoming" ? "Decline" : ["preparing", "dialing", "ringing", "accepting"].includes(view.phase) ? "Cancel" : "End call")}</button>
        </div>
        {view.callType === "video" && view.qualityPeer && ["connecting", "connected"].includes(view.phase) && <VideoQualityControls peer={view.qualityPeer} cameraVersion={cameraVersion} cameraOff={cameraOff} mini={mode === "mini"} />}
        {isVideo && canResize && mode !== "mini" && <button type="button" className="mc-wa-options-toggle" aria-expanded={showOptions} onClick={() => setOptionsOpen(v => !v)}>{showOptions ? "Hide camera & audio settings" : "Camera & audio settings"}</button>}
        {["connecting", "connected"].includes(view.phase) && <div className="mc-call-details" hidden={mode === "mini" || (isVideo && !showOptions)}>
          <p role="status" className="mc-call-mic-state">{muted ? "Microphone muted" : "Microphone on"}</p>
          {view.callType === "video" && <>
            <p role="status" className="mc-call-camera-state">{cameraOff ? "Your camera is off · audio connection stays active" : "Your camera is on"}{cameraSync === "pending" ? " · Updating status…" : ""}</p>
            <CameraControls info={cameraInfo} busy={cameraSwitching} error={cameraError} cameraOff={cameraOff} canSwitch={view.phase === "connected"} onSwitch={target => actions.current.switchCamera?.(target)} />
            {cameraSync === "error" && <div className="mc-camera-sync-error" role="status">Camera changed locally. The other device may not have received the status. <button type="button" className="mc-call-enable" onClick={() => actions.current.retryCamera?.()}>Retry status</button></div>}
          </>}
          <AudioOutputControls audio={audioEl} />
        </div>}
      </section>
    </div>, document.body)}
  </>;
});
export default VoiceCall;
