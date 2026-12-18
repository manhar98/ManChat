import { useEffect, useRef } from "react";
import { attachmentFiles } from "../utils/advancedAttachmentOptions.mjs";
import "./Menu9.css";
import {destination} from "../utils/attachmentNavigation9.mjs";
import { ContactPicker } from "./Contact4.jsx";
import { LocationPicker } from "./Location8.jsx";
import { StickerPicker } from "./Sticker7.jsx";
import { EventPicker } from "./Event6.jsx";
import { PollPicker } from "./Poll5.jsx";

export default function AdvancedAttachmentMenu({ onChoose, onClose, contactBlocked, onContactDraft }) {
  const panel = useRef(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);


  useEffect(() => {
    const root = panel.current;
    const chat = root?.closest(".mc-normal-chat");
    if (chat?.querySelector(".mc-normal-attach") === document.activeElement) {
      root.querySelector(".mc-aa-file input")?.focus({preventScroll:true});
    }
  }, []);

  function navigate(event) {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey ||
        event.defaultPrevented || event.target.closest("dialog")) return;
    const grid = event.currentTarget;
    const items = Array.from(grid.querySelectorAll(":scope > button.mc-aa-file, :scope > label.mc-aa-file > input"));
    const index = items.indexOf(event.target);
    if (index < 0) return;
    const style = getComputedStyle(grid);
    const columns = style.gridTemplateColumns.split(" ").length;
    const next = destination(event.key,index,items.map(el=>!el.disabled),columns,style.direction==="rtl");
    if (next < 0) return;
    event.preventDefault();
    items[next].focus();
  }

  function restoreFocusAndClose() {
    const trigger = panel.current?.closest(".mc-normal-chat")?.querySelector(".mc-normal-attach");
    closeRef.current?.();
    trigger?.focus();
  }

  useEffect(() => {
    function handleEscape(event) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const chat = panel.current?.closest(".mc-normal-chat");
      if (panel.current?.querySelector("dialog[open]")) return;
      if (!chat || !chat.contains(document.activeElement)) return;
      event.preventDefault();
      event.stopPropagation();
      const trigger = chat.querySelector(".mc-normal-attach");
      closeRef.current?.();
      trigger?.focus();
    }
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, []);

  return (
    <section ref={panel} className="mc-advanced-attachment mc9" aria-label="Share attachments">
      <header className="mc-aa-header">
        <strong>Share attachments</strong>
        <button className="mc-aa-close" type="button" aria-label="Close attachments" onClick={restoreFocusAndClose}>✕</button>
      </header>
      {contactBlocked && <p className="mc9-note">Finish your draft to unlock more options.</p>}
      <div className="mc-aa-files" onKeyDown={navigate}>
        {attachmentFiles.map(option => (
          <label key={option.id} className={"mc-aa-file mc-aa-"+option.id}>
            <span className="mc-aa-icon" aria-hidden="true">{option.symbol}</span>
            <span className="mc-aa-label">
              <strong>{option.title}</strong>
              <small>{option.detail}</small>
            </span>
            <input type="file" aria-label={option.title} title={option.detail} accept={option.accept}
              capture={option.capture} onChange={onChoose} />
          </label>
        ))}
        <ContactPicker blocked={contactBlocked} onDraft={onContactDraft} />
        <PollPicker blocked={contactBlocked} onDraft={onContactDraft} />
        <EventPicker blocked={contactBlocked} onDraft={onContactDraft} />
        <StickerPicker blocked={contactBlocked} onChoose={onChoose} />
        <LocationPicker blocked={contactBlocked} onDraft={onContactDraft} />
      </div>
    </section>
  );
}
