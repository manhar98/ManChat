import { useEffect, useRef, useState } from "react";
import { sendNormalText } from "../utils/normalTextApi.mjs";
import { MEDIA_ACCEPT, validateNormalFile, sendNormalMedia } from "../utils/normalMediaApi.mjs";
import { sendNormalVoice } from "../utils/normalVoiceApi.mjs";
import { createVoiceRecorder } from "../utils/normalVoiceRecorder.mjs";
import "./NormalChatPanel.css";

function VoicePreview({ file }) {
  const audio = useRef(null);
  useEffect(() => {
    const el = audio.current;
    const url = URL.createObjectURL(file);
    if (el) el.src = url;
    return () => { if (el) { el.pause(); el.removeAttribute("src"); } URL.revokeObjectURL(url); };
  }, [file]);
  return <audio ref={audio} controls preload="metadata" aria-label="Voice message preview"/>;
}

export default function NormalChatPanel({ apiUrl, authToken, senderId, receiverId, allowed, loading, onSent, children, encrypted, onRecordingStatus, replyTo, onClearReply }) {
  const [mode, setMode] = useState("normal");
  const [text, setText] = useState("");
  const [file, setFile] = useState(null);
  const [voice, setVoice] = useState(null);
  const [phase, setPhase] = useState("idle");
  const recorder = useRef(null);
  const recording = phase !== "idle";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(null);
  const chatPanel = useRef(null);
  useEffect(() => {
    if (mode !== "normal") return;
    const history = chatPanel.current?.querySelector(".mc-normal-history");
    if (history) history.scrollTop = history.scrollHeight;
  }, [mode, receiverId, loading]);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; setBusy(false); }, [authToken]);
  useEffect(() => {
    const instance = createVoiceRecorder({
      secure: window.isSecureContext, mediaDevices: navigator.mediaDevices, Recorder: window.MediaRecorder,
      onState: state => { setPhase(state); onRecordingStatus?.(state); },
      onFile: setVoice, onError: setError,
    });
    recorder.current = instance;
    return () => { instance.cancel(false); recorder.current = null; setPhase("idle"); setVoice(null); onRecordingStatus?.("idle"); };
  }, [onRecordingStatus, authToken]);
  function startVoice() {
    if (!allowed || loading || busy || file || voice || replyTo || text.trim() || recording || pending.current) return;
    setError(""); recorder.current?.start();
  }
  function chooseFile(event) {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (!chosen || voice || recording || busy || replyTo) return;
    try { validateNormalFile(chosen); setFile(chosen); setError(""); }
    catch (err) { setFile(null); setError(err.message); }
  }
  async function submit(event) {
    event.preventDefault();
    if (mode !== "normal" || !allowed || loading || pending.current || recording || (!voice && !file && !text.trim())) return;
    const controller = new AbortController();
    pending.current = controller;
    const timer = setTimeout(() => controller.abort(), file || voice ? 90000 : 20000);
    setBusy(true); setError("");
    try {
      const args = { apiUrl, authToken, senderId, receiverId, text, ...(replyTo && !file && !voice ? {replyTo: String(replyTo._id)} : {}), signal: controller.signal };
      const item = voice ? await sendNormalVoice({ ...args, file: voice }) : file ? await sendNormalMedia({ ...args, file }) : await sendNormalText(args);
      if (pending.current !== controller || controller.signal.aborted) return;
      onSent(item, authToken);
      setText(""); setFile(null); setVoice(null); onClearReply?.();
    } catch (err) {
      if (pending.current === controller) setError(controller.signal.aborted || err instanceof TypeError ? "Message not confirmed. Check history before retrying." : (err.message || "Message not confirmed. Check history before retrying."));
    } finally {
      clearTimeout(timer);
      if (pending.current === controller) { pending.current = null; setBusy(false); }
    }
  }
  return <section className="mc-normal-chat" data-mode={mode} ref={chatPanel}>
    <div className="mc-normal-mode" role="group" aria-label="Chat mode">
      <button type="button" disabled={busy || recording} aria-pressed={mode === "normal"} onClick={() => {setMode("normal");setError("");}}>Normal chat</button>
      <button type="button" disabled={busy || recording} aria-pressed={mode === "encrypted"} onClick={() => {setMode("encrypted");setText("");setFile(null);setVoice(null);onClearReply?.();setError("");}}>Encrypted chat</button>
    </div>
    {mode === "encrypted" ? encrypted : <>
      <p className="mc-normal-notice">Normal chat — not end-to-end encrypted. Messages are stored on the ManChat server.</p>
      {typeof children === "function" ? children({selectReply: item => { if(!allowed || loading || busy || recording || file || voice) {setError("Finish or discard the attachment/recording first.");return;} setError("");onClearReply?.(item); }, actionsDisabled: busy || recording}) : children}
      {replyTo && <div className="mc-normal-selected mc-normal-reply"><span>Replying to: {String(replyTo.text || "").slice(0,160)}</span><button type="button" disabled={busy} onClick={()=>onClearReply?.()}>Cancel reply</button></div>}
      {file && <div className="mc-normal-selected" aria-live="polite"><span>{file.name} · {(file.size / 1024).toFixed(0)} KB</span><button type="button" disabled={busy} onClick={() => setFile(null)}>Remove</button></div>}
      {recording && <div className="mc-normal-voice" role="status">
        <span>{phase === "requesting" ? "Waiting for microphone…" : phase === "stopping" ? "Finishing recording…" : "● Recording voice message (max 2 minutes)"}</span>
        <button type="button" disabled={phase !== "recording"} onClick={() => recorder.current?.stop()}>Stop</button>
        <button type="button" onClick={() => recorder.current?.cancel()}>Cancel</button>
      </div>}
      {voice && <div className="mc-normal-voice"><VoicePreview file={voice}/><button type="button" disabled={busy} onClick={() => setVoice(null)}>Discard voice</button></div>}
      <form className="mc-normal-composer" onSubmit={submit}>
        <label className="mc-normal-attach" title="Attach photo, video or document">
          <span aria-hidden="true">📎</span><input type="file" aria-label="Attach file" accept={MEDIA_ACCEPT} disabled={!allowed || busy || loading || recording || !!voice || !!replyTo} onChange={chooseFile}/>
        </label>
        <input aria-label="Normal message" placeholder={allowed ? (file ? "Add a caption (optional)..." : "Type a message...") : "Messaging unavailable"} value={text} maxLength={5000} disabled={!allowed || busy || loading || recording || !!voice} onChange={e=>setText(e.target.value)}/>
        <button type="button" aria-label="Record voice message" title="Record voice message" disabled={!allowed || busy || loading || recording || !!file || !!voice || !!replyTo || !!text.trim()} onClick={startVoice}>🎙️</button>
        <button type="submit" aria-label="Send message" className="mc-normal-send" disabled={!allowed || busy || loading || recording || (!voice && !file && !text.trim())}>{busy ? (file || voice ? "Uploading…" : "Sending…") : <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13"/></svg>}</button>
      </form>
      {error && <p role="alert" className="mc-normal-error">{error}</p>}
    </>}
  </section>;
}
