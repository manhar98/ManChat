import { useRef, useState } from "react";
import { INVITE_TEXT, MANCHAT_PUBLIC_URL } from "../utils/manchatLinks.mjs";

export default function ManChatInvite() {
  const [notice, setNotice] = useState("");
  const [showManual, setShowManual] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  async function copyInvite() {
    try {
      if (!navigator.clipboard?.writeText) throw Error("Clipboard unavailable");
      await navigator.clipboard.writeText(INVITE_TEXT);
      setNotice("Invite link copied. Paste it in any messaging app.");
      setShowManual(false);
    } catch {
      setShowManual(true);
      setNotice("Select and copy the invite below.");
    }
  }
  async function share() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice("");
    try {
      if (typeof navigator.share === "function") {
        try {
          await navigator.share({title:"ManChat",text:"Join me on ManChat!",url:MANCHAT_PUBLIC_URL});
          setNotice("Share request completed.");
          return;
        } catch (error) {
          if (error?.name === "AbortError") return;
        }
      }
      await copyInvite();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <div style={{display:"grid",gap:6,minWidth:0}}>
      <button type="button" disabled={busy} onClick={share}>Invite friends · Share ManChat</button>
      <button type="button" disabled={busy} onClick={copyInvite}>Copy invite link</button>
      {notice && <small role="status" style={{overflowWrap:"anywhere"}}>{notice}</small>}
      {showManual && <textarea aria-label="ManChat invite link" readOnly rows={3}
        value={INVITE_TEXT} onFocus={event=>event.currentTarget.select()}
        style={{width:"100%",boxSizing:"border-box",resize:"vertical"}} />}
    </div>
  );
}
