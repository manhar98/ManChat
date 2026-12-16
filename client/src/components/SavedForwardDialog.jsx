import {
  useEffect,
  useRef,
  useState,
} from "react";

import {
  searchForwardContacts,
  forwardSavedMessage,
} from "../utils/savedForwardApi.mjs";

import "./SavedForwardDialog.css";

export default function SavedForwardDialog({
  item,
  currentUserId,
  onClose,
  onSuccess,
}) {
  const [query, setQuery] = useState("");
  const [contacts, setContacts] = useState([]);
  const [selected, setSelected] = useState(null);

  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const dialogRef = useRef(null);
  const sendRef = useRef(null);
  const sendingRef = useRef(false);

  // OPEN PRIVATE DIALOG
  useEffect(() => {
    const dialog = dialogRef.current;

    if (dialog && !dialog.open) {
      dialog.showModal();
    }

    return () => {
      sendRef.current?.abort();
      dialog?.close();
    };
  }, []);

  // SEARCH CONTACTS
  useEffect(() => {
    const search = query.trim();

    if (!search) return;

    const controller = new AbortController();

    const timer = setTimeout(async () => {
      setLoading(true);
      setError("");

      try {
        const users = await searchForwardContacts(
          search,
          controller.signal
        );

        if (!controller.signal.aborted) {
          setContacts(
            users.filter(
              user => user._id !== currentUserId
            )
          );
        }

      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err.message);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 400);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, currentUserId]);

  function changeSearch(event) {
    setQuery(event.target.value);
    setContacts([]);
    setSelected(null);
    setLoading(false);
    setError("");
  }

  // FORWARD SAVED MESSAGE
  async function handleForward() {
    if (!selected || sendingRef.current) return;

    sendingRef.current = true;

    setSending(true);
    setError("");

    const controller = new AbortController();

    sendRef.current = controller;

    try {
      await forwardSavedMessage({
        item,
        senderId: currentUserId,
        receiverId: selected._id,
        signal: controller.signal,
      });

      if (!controller.signal.aborted) {
        onSuccess(selected.name);
      }

    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err.message);
      }
    } finally {
      sendingRef.current = false;

      if (!controller.signal.aborted) {
        setSending(false);
      }
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="mc-forward-dialog"
      aria-labelledby="mc-forward-title"
      onCancel={event => {
        event.preventDefault();

        if (!sendingRef.current) {
          onClose();
        }
      }}
    >
      <section className="mc-forward-page">

        {/* HEADER */}
        <header className="mc-forward-header">
          <button
            type="button"
            aria-label="Close forwarding"
            disabled={sending}
            onClick={onClose}
          >
            ←
          </button>

          <h2 id="mc-forward-title">
            Forward to...
          </h2>
        </header>

        {/* SAVED ITEM INFORMATION */}
        <div className="mc-forward-original">
          <span className="mc-forward-file-icon">
            {item.messageType === "text"
              ? "📝"
              : "📎"}
          </span>

          <div>
            <strong>
              {item.attachment?.fileName ||
                item.text ||
                "Saved message"}
            </strong>

            <small>From Saved Messages</small>
          </div>
        </div>

        <p className="mc-forward-privacy">
          This will send a separate copy in a normal
          chat. It is not end-to-end encrypted.
        </p>

        {/* CONTACT SEARCH */}
        <div className="mc-forward-search">
          <input
            type="search"
            value={query}
            maxLength={100}
            disabled={sending}
            placeholder="Search name or mobile number"
            aria-label="Search contacts"
            onChange={changeSearch}
          />
        </div>

        {error && (
          <div role="alert" className="mc-forward-error">
            {error}
          </div>
        )}

        {/* CONTACT LIST */}
        <div className="mc-forward-contacts">

          {!query.trim() && (
            <p className="mc-forward-empty">
              Search a contact to forward this message.
            </p>
          )}

          {loading && (
            <p className="mc-forward-empty">
              Searching contacts...
            </p>
          )}

          {!loading &&
            query.trim() &&
            !contacts.length &&
            !error && (
              <p className="mc-forward-empty">
                No contacts found
              </p>
          )}

          {contacts.map(contact => (
            <button
              key={contact._id}
              type="button"
              className={
                "mc-forward-contact" +
                (selected?._id === contact._id
                  ? " active"
                  : "")
              }
              aria-pressed={
                selected?._id === contact._id
              }
              disabled={sending}
              onClick={() => setSelected(contact)}
            >
              <span className="mc-forward-avatar">
                {contact.profilePicture ? (
                  <img
                    src={contact.profilePicture}
                    alt=""
                  />
                ) : (
                  (contact.name || "U")
                    .charAt(0)
                    .toUpperCase()
                )}
              </span>

              <span className="mc-forward-contact-info">
                <strong>
                  {contact.name || "ManChat User"}
                </strong>

                <small>
                  {contact.phone || "ManChat User"}
                </small>
              </span>

              <span
                className="mc-forward-radio"
                aria-hidden="true"
              >
                {selected?._id === contact._id
                  ? "✓"
                  : ""}
              </span>
            </button>
          ))}
        </div>

        {/* FORWARD BUTTON */}
        <footer className="mc-forward-footer">
          <div>
            <small>Selected recipient</small>

            <strong>
              {selected?.name || "Select a contact"}
            </strong>
          </div>

          <button
            type="button"
            disabled={!selected || sending}
            onClick={handleForward}
          >
            {sending ? "Sending..." : "Forward ➤"}
          </button>
        </footer>

      </section>
    </dialog>
  );
}