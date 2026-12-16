import ManChatLinkText from "./ManChatLinkText.jsx";
import {
  useState,
  useEffect,
  useRef,
  useCallback,
} from "react";

import {
  getSavedMessages,
  getSavedStorage,
  saveNote,
  saveFile,
  editSavedMessage,
  pinSavedMessage,
  deleteSavedMessage,
  downloadSavedFile,
} from "../utils/savedMessagesApi.mjs";

import "./SavedMessages.css";
import SavedForwardDialog from "./SavedForwardDialog.jsx";
import SavedAttachmentMenu from "./SavedAttachmentMenu.jsx";
import SavedMediaPreview from "./SavedMediaPreview.jsx";

const FILTERS = [
  ["all", "All"],
  ["image", "Photos"],
  ["video", "Videos"],
  ["document", "Documents"],
  ["audio", "Audio"],
  ["text", "Notes"],
];

function formatSize(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function fileIcon(type) {
  const icons = {
    image: "🖼️",
    video: "🎬",
    document: "📄",
    audio: "🎵",
    text: "📝",
  };

  return icons[type] || "📁";
}

export default function SavedMessages({ onClose, currentUserId }) {
  const [items, setItems] = useState([]);
  const [forwardItem, setForwardItem] = useState(null);
  const [previewItem, setPreviewItem] = useState(null);
  const [storage, setStorage] = useState(null);

  const [text, setText] = useState("");
  const [file, setFile] = useState(null);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [menuId, setMenuId] = useState(null);
  const [editId, setEditId] = useState(null);

  const [cursor, setCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);

  const [cleanupIds, setCleanupIds] = useState([]);


  const editorRef = useRef(null);
  const dialogRef = useRef(null);
  const sessionRef = useRef(null);
  const busyRef = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 350);

    return () => clearTimeout(timer);
  }, [search]);

  const refresh = useCallback(async (signal) => {
    const [messages, usage] = await Promise.all([
      getSavedMessages(null, signal, {
    search: debouncedSearch,
    type: filter,
    pinned: pinnedOnly,
  }),
      getSavedStorage(signal),
    ]);

    if (signal?.aborted) return;

    setItems(messages.data || []);
    setCursor(messages.nextCursor);
    setHasMore(messages.hasMore);
    setStorage(usage.data);
  }, [debouncedSearch, filter, pinnedOnly]);

  useEffect(() => {
    const controller = new AbortController();

    sessionRef.current = controller;

    const dialog = dialogRef.current;

    if (dialog && !dialog.open) {
      dialog.showModal();
    }

    return () => {
      controller.abort();
      dialog?.close();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    refresh(controller.signal)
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

    return () => controller.abort();
  }, [refresh]);

  async function run(action) {
    if (busyRef.current) return;

    const signal = sessionRef.current?.signal;

    if (!signal || signal.aborted) return;

    busyRef.current = true;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      await action(signal);
    } catch (err) {
      if (!signal.aborted) {
        setError(err.message);
      }
    } finally {
      busyRef.current = false;

      if (!signal.aborted) {
        setBusy(false);
      }
    }
  }

  function resetComposer() {
    setText("");
    setFile(null);
    setEditId(null);


  }

  function selectFile(selected) {

    if (!selected) return;

    if (
      selected.size < 1 ||
      selected.size > 10 * 1024 * 1024
    ) {
      setError("Select a file smaller than or equal to 10 MB");
      setFile(null);
      return;
    }

    setError("");
    setFile(selected);
  }

  function handleSave(event) {
    event.preventDefault();

    if (!text.trim() && !file && !editId) return;

    run(async signal => {
      if (editId) {
        await editSavedMessage(editId, text);
      } else if (file) {
        await saveFile(file, text);
      } else {
        await saveNote(text);
      }

      if (signal.aborted) return;

      resetComposer();

      setNotice("Saved successfully");

      await refresh(signal);
    });
  }

  function handlePin(item) {
    setMenuId(null);

    run(async signal => {
      await pinSavedMessage(
        item._id,
        !item.isPinned
      );

      await refresh(signal);
    });
  }

  function handleEdit(item) {
    setMenuId(null);
    setFile(null);
    setEditId(item._id);
    setText(item.text || "");

    editorRef.current?.focus();
  }

  function handleDelete(id, retry = false) {
    if (
      !retry &&
      !window.confirm("Delete this saved item permanently?")
    ) {
      return;
    }

    setMenuId(null);

    run(async signal => {
      const result = await deleteSavedMessage(id);

      if (signal.aborted) return;

      if (result.cleanupPending) {
        setCleanupIds(previous =>
          [...new Set([...previous, id])]
        );

        setNotice(
          "Item hidden. File cleanup is still pending."
        );
      } else {
        setCleanupIds(previous =>
          previous.filter(value => value !== id)
        );

        setNotice("Deleted successfully");
      }

      if (editId === id) resetComposer();

      await refresh(signal);
    });
  }

  function handleDownload(item) {
    setMenuId(null);

    run(signal =>
      downloadSavedFile(
        item._id,
        item.attachment?.fileName,
        signal
      )
    );
  }

  function loadMore() {
    if (!hasMore || !cursor) return;

    run(async signal => {
      const result = await getSavedMessages(cursor, signal, {
    search: debouncedSearch,
    type: filter,
    pinned: pinnedOnly,
  });

      if (signal.aborted) return;

      setItems(previous => {
        const map = new Map(
          previous.map(item => [item._id, item])
        );

        for (const item of result.data || []) {
          map.set(item._id, item);
        }

        return [...map.values()];
      });

      setCursor(result.nextCursor);
      setHasMore(result.hasMore);
    });
  }

  const visibleItems = [...items].sort((a, b) =>
      Number(Boolean(b.isPinned)) -
      Number(Boolean(a.isPinned)) ||
      new Date(b.createdAt) - new Date(a.createdAt)
    );

  return (
    <dialog
      ref={dialogRef}
      className="mc-saved-dialog"
      aria-labelledby="mc-saved-title"
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
    >
      <section className="mc-saved-page">
    {forwardItem && (
      <SavedForwardDialog
        key={forwardItem._id}
        item={forwardItem}
        currentUserId={currentUserId}
        onClose={() => setForwardItem(null)}
        onSuccess={name => {
          setForwardItem(null);
          setNotice("Forwarded successfully to " + name);
        }}
      />
    )}
    {previewItem && (
      <SavedMediaPreview
        key={previewItem._id}
        item={previewItem}
        onClose={() => setPreviewItem(null)}
      />
    )}

        {/* HEADER */}
        <header className="mc-saved-header">
          <button
            type="button"
            aria-label="Close saved messages"
            onClick={onClose}
          >
            ←
          </button>

          <div className="mc-saved-logo">🔖</div>

          <div>
            <h2 id="mc-saved-title">
              Saved Messages
            </h2>

            <small>Your private storage</small>
          </div>

          <button
            type="button"
            aria-label="Refresh saved messages"
            disabled={busy}
            onClick={() => run(refresh)}
          >
            ↻
          </button>
        </header>

        {/* STORAGE */}
        {storage && (
          <div className="mc-saved-storage">
            <div className="mc-saved-storage-row">
              <strong>☁ Storage Usage</strong>

              <span>
                {formatSize(storage.usedBytes)}
                {" / "}
                {formatSize(storage.limitBytes)}
              </span>
            </div>

            <div
              className="mc-saved-progress"
              role="progressbar"
              aria-label="Storage used"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={storage.percentage}
            >
              <div
                style={{
                  width: `${storage.percentage}%`,
                  background:
                    storage.percentage >= 90
                      ? "#dc2626"
                      : "#008069",
                }}
              />
            </div>

            <small>
              {storage.itemCount} / {storage.maxItems}
              {" saved items · "}
              {formatSize(storage.remainingBytes)}
              {" available"}
            </small>
          </div>
        )}

        {/* SEARCH */}
        <div className="mc-saved-search">
          <input
            type="search"
            placeholder="Search all saved messages..."
    maxLength={100}
    disabled={busy}
            value={search}
            onChange={event =>
              setSearch(event.target.value)
            }
          />
        </div>

        {/* FILTERS */}
        <div className="mc-saved-filters">
          {FILTERS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
    disabled={busy}
              className={
                filter === value ? "active" : ""
              }
              onClick={() => setFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mc-saved-pinned-filter">
    <label>
      <input
        type="checkbox"
        checked={pinnedOnly}
        disabled={busy}
        onChange={event =>
          setPinnedOnly(event.target.checked)
        }
      />
      Pinned messages only
    </label>
  </div>

  {error && (
    <div className="mc-saved-error" role="alert">
            {error}
          </div>
        )}

        {notice && (
          <div className="mc-saved-notice" role="status">
            {notice}
          </div>
        )}

        {cleanupIds.map(id => (
          <button
            key={id}
            type="button"
            disabled={busy}
            onClick={() => handleDelete(id, true)}
          >
            Retry pending file deletion
          </button>
        ))}

        {/* SAVED ITEMS */}
        <div className="mc-saved-list">

          {loading && (
            <p className="mc-saved-empty">
              Loading saved messages...
            </p>
          )}

          {!loading && !visibleItems.length && (
            <div className="mc-saved-empty">
              <div>🔖</div>
              <h3>No matching saved messages</h3>
              <p>
                Save your important notes and files here.
              </p>
            </div>
          )}

          {visibleItems.map(item => (
            <article
              className="mc-saved-item"
              key={item._id}
            >
              {item.isPinned && (
                <small className="mc-saved-pinned">
                  📌 Pinned
                </small>
              )}

              <div className="mc-saved-item-row">

                <div className="mc-saved-file-icon">
                  {fileIcon(item.messageType)}
                </div>

                <div className="mc-saved-item-content">

                  {item.attachment && (
                    <>
                      <strong>
                        {item.attachment.fileName}
                      </strong>

                      <small>
                        {formatSize(
                          item.attachment.fileSize
                        )}
                        {" · "}
                        {item.messageType}
                      </small>
                    </>
                  )}

                  {item.text && (
                    <p><ManChatLinkText text={item.text} /></p>
                  )}

                  <small>
                    {new Date(
                      item.createdAt
                    ).toLocaleString()}
                  </small>

                </div>

                {item.attachment &&
    ["image", "video", "audio"].includes(item.messageType) && (
      <button
        type="button"
        title="Preview"
        aria-label="Preview saved media"
        disabled={busy}
        onClick={() => setPreviewItem(item)}
      >
        ▷
      </button>
  )}

  {item.attachment && (
    <button
                    type="button"
                    title="Download"
                    aria-label="Download saved file"
                    disabled={busy}
                    onClick={() =>
                      handleDownload(item)
                    }
                  >
                    ↓
                  </button>
                )}

                <button
                  type="button"
                  aria-label="Saved message actions"
                  aria-expanded={menuId === item._id}
                  disabled={busy}
                  onClick={() =>
                    setMenuId(
                      menuId === item._id
                        ? null
                        : item._id
                    )
                  }
                >
                  ⋮
                </button>

              </div>

              {menuId === item._id && (
    <div className="mc-saved-actions">

      {["text", "image", "video", "document"].includes(
        item.messageType
      ) && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setMenuId(null);
            setForwardItem(item);
          }}
        >
          Forward
        </button>
      )}
                  <button
                    type="button"
                    onClick={() => handlePin(item)}
                  >
                    {item.isPinned ? "Unpin" : "Pin"}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleEdit(item)}
                  >
                    Edit
                  </button>

                  <button
                    type="button"
                    className="mc-saved-delete"
                    onClick={() =>
                      handleDelete(item._id)
                    }
                  >
                    Delete
                  </button>
                </div>
              )}

            </article>
          ))}

          {hasMore && (
            <button
              type="button"
              className="mc-saved-load-more"
              disabled={busy}
              onClick={loadMore}
            >
              Load more saved messages
            </button>
          )}
        </div>

        {/* COMPOSER */}
        <form
          className="mc-saved-composer"
          onSubmit={handleSave}
        >
          {editId && (
            <div className="mc-saved-selected">
              Editing saved message

              <button
                type="button"
                disabled={busy}
                onClick={resetComposer}
              >
                ✕
              </button>
            </div>
          )}

          {file && (
            <div className="mc-saved-selected">
              <span>
                📎 {file.name}
                {" · "}
                {formatSize(file.size)}
              </span>

              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setFile(null);

                }}
              >
                ✕
              </button>
            </div>
          )}

          <div className="mc-saved-composer-row">

            <SavedAttachmentMenu
    disabled={busy || Boolean(editId)}
    onSelect={selectFile}
  />

            <textarea
              ref={editorRef}
              rows={1}
              maxLength={5000}
              value={text}
              disabled={busy}
              placeholder={
                file
                  ? "Add caption..."
                  : "Write a private note..."
              }
              onChange={event =>
                setText(event.target.value)
              }
            />

            <button
              type="submit"
              className="mc-saved-send"
              disabled={
                busy ||
                (!text.trim() && !file && !editId)
              }
            >
              {busy
                ? "..."
                : editId
                  ? "Update"
                  : "Save"}
            </button>

          </div>
        </form>
      </section>
    </dialog>
  );
}


// PRIVATE MEDIA PREVIEW
export async function getSavedMediaPreview(id, signal) {
  const token = localStorage.getItem("token");

  if (!token) {
    throw new Error("Please login again");
  }

  const response = await fetch(
    `${BASE}/media/${validId(id)}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
      signal,
    }
  );

  if (!response.ok) {
    throw new Error("Could not load private media");
  }

  const type = (
    response.headers.get("content-type") || ""
  ).split(";")[0].toLowerCase();

  const allowedTypes = [
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "video/mp4",
    "video/webm",
    "audio/mpeg",
    "audio/mp3",
    "audio/wav",
    "audio/x-wav",
    "audio/webm",
  ];

  if (!allowedTypes.includes(type)) {
    await response.body?.cancel();

    throw new Error(
      "Preview not supported. Download this file instead."
    );
  }

  const blob = await response.blob();

  if (blob.size > 10 * 1024 * 1024) {
    throw new Error("Preview file exceeds size limit");
  }

  if (
    signal?.aborted ||
    localStorage.getItem("token") !== token
  ) {
    throw new Error("Session changed");
  }

  return blob;
}