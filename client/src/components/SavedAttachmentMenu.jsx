import { useRef, useState } from "react";
import "./SavedAttachmentMenu.css";

export default function SavedAttachmentMenu({
  disabled,
  onSelect,
}) {
  const [open, setOpen] = useState(false);

  const galleryRef = useRef(null);
  const cameraRef = useRef(null);
  const videoRef = useRef(null);
  const documentRef = useRef(null);

  function choose(event) {
    const file = event.target.files?.[0];

    event.target.value = "";

    if (file) {
      onSelect(file);
    }

    setOpen(false);
  }

  function pick(ref) {
    ref.current?.click();
    setOpen(false);
  }

  const options = [
    {
      name: "Gallery",
      icon: "🖼",
      color: "#9333ea",
      ref: galleryRef,
    },
    {
      name: "Camera",
      icon: "📷",
      color: "#db2777",
      ref: cameraRef,
    },
    {
      name: "Video",
      icon: "🎥",
      color: "#ea580c",
      ref: videoRef,
    },
    {
      name: "Document",
      icon: "📄",
      color: "#2563eb",
      ref: documentRef,
    },
  ];

  return (
    <div
      className="mc-saved-attachment"
      onKeyDown={event => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <input
        ref={galleryRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        hidden
        onChange={choose}
      />

      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={choose}
      />

      <input
        ref={videoRef}
        type="file"
        accept="video/mp4,video/webm"
        hidden
        onChange={choose}
      />

      <input
        ref={documentRef}
        type="file"
        accept=".pdf,.docx,.xlsx,.mp3,.wav"
        hidden
        onChange={choose}
      />

      <button
        type="button"
        className="mc-saved-attach"
        aria-label="Attach saved file"
        aria-expanded={open && !disabled}
        disabled={disabled}
        onClick={() => setOpen(value => !value)}
      >
        {open && !disabled ? "✕" : "📎"}
      </button>

      {open && !disabled && (
        <div
          className="mc-saved-attachment-menu"
          aria-label="Attachment options"
        >
          {options.map(option => (
            <button
              type="button"
              key={option.name}
              onClick={() => pick(option.ref)}
            >
              <span
                className="mc-saved-attachment-icon"
                style={{
                  background: option.color,
                }}
              >
                {option.icon}
              </span>

              <small>{option.name}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}