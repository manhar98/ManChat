import { useEffect, useState, useRef } from "react";

import {
  getSavedMediaPreview,
} from "../utils/savedMessagesApi.mjs";

export default function SavedMediaPreview({
  item,
  onClose,
}) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const dialogRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();

    const dialog = dialogRef.current;

    let objectUrl = "";

    if (dialog && !dialog.open) {
      dialog.showModal();
    }

    getSavedMediaPreview(
      item._id,
      controller.signal
    )
      .then(blob => {
        if (controller.signal.aborted) return;

        objectUrl = URL.createObjectURL(blob);

        setUrl(objectUrl);
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setError(err.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();

      dialog?.close();

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [item._id]);

  return (
    <dialog
      ref={dialogRef}
      className="mc-saved-preview-dialog"
      aria-label="Private media preview"
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="mc-saved-preview-header">
        <strong>
          {item.attachment?.fileName || "Media"}
        </strong>

        <button
          type="button"
          aria-label="Close preview"
          onClick={onClose}
        >
          ✕
        </button>
      </header>

      <div className="mc-saved-preview-body">
        {loading && (
          <p>Loading private media...</p>
        )}

        {error && (
          <p role="alert">{error}</p>
        )}

        {url && item.messageType === "image" && (
          <img src={url} alt="Saved image" />
        )}

        {url && item.messageType === "video" && (
          <video
            src={url}
            controls
            playsInline
          />
        )}

        {url && item.messageType === "audio" && (
          <audio
            src={url}
            controls
          />
        )}
      </div>
    </dialog>
  );
}