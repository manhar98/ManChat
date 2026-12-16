import "./ManChatNavigation.css";

export function NavIcon({ name }) {
  const icons = {
    chats: (
      <>
        <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.8-4A8.5 8.5 0 1 1 21 11.5Z" />
        <path d="M8 10h8M8 14h5" />
      </>
    ),

    calls: (
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 18 18 0 0 1-7.9-2.8 18 18 0 0 1-5.5-5.5 18 18 0 0 1-2.8-7.9A2 2 0 0 1 5.6 3h3a2 2 0 0 1 2 1.7l.6 3a2 2 0 0 1-.6 2.1L9.3 11a14 14 0 0 0 5.7 5.7l1.3-1.3a2 2 0 0 1 2.1-.6l2.9.6a2 2 0 0 1 .7 1.5Z" />
    ),

    status: (
      <>
        <circle cx="12" cy="12" r="4" />
        <circle
          cx="12"
          cy="12"
          r="9"
          strokeDasharray="8 5"
        />
      </>
    ),

    groups: (
      <>
        <circle cx="9" cy="7" r="3" />
        <path d="M2 21v-3a7 7 0 0 1 14 0v3" />
        <path d="M17 4a3 3 0 0 1 0 6M18 14a5 5 0 0 1 4 5v2" />
      </>
    ),

    settings: (
      <>
        <path d="m10 2-.6 3-2 .9-2.6-1.6L2 7.1l1.6 2.6-.9 2-3 .6"
          transform="translate(1 0)"
          opacity="0"
        />
        <path d="M9 3h6l.7 3 2 .9 2.7-1.2 3 5.1-2.4 2v2.3l2.4 2-3 5.1-2.7-1.2-2 .9-.7 3H9l-.7-3-2-.9-2.7 1.2-3-5.1L3 15.1v-2.3l-2.4-2 3-5.1 2.7 1.2 2-.9Z"
          transform="translate(2.4 -.1) scale(.8)"
        />
        <circle cx="12" cy="12" r="3.2" />
      </>
    ),
  };

  return (
    <svg
      width="25"
      height="25"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {icons[name]}
    </svg>
  );
}

export default function ManChatNavigation({
  active,
  onChats,
  onCalls,
  onStatus,
  onGroups,
  onProfile,
  profileImage,
  fallbackImage,
  notificationControl,
  hideOnMobile,
}) {
  const items = [
    ["chats", "Chats", onChats],
    ["calls", "Calls", onCalls],
    ["status", "Status", onStatus],
    ["groups", "Groups", onGroups],
  ];

  return (
    <nav
      className="mc-nav-rail"
      aria-label="ManChat navigation"
      data-mobile-hidden={
        hideOnMobile ? "true" : "false"
      }
    >
      {items.map(([key, label, action]) => (
        <button
          key={key}
          type="button"
          className={
            "mc-nav-button" +
            (active === key ? " mc-nav-active" : "")
          }
          title={label}
          aria-label={label}
          aria-current={
            active === key ? "page" : undefined
          }
          onClick={action}
        >
          <NavIcon name={key} />
        </button>
      ))}

      <div className="mc-nav-spacer" />

      {notificationControl}

      <button
        type="button"
        className="mc-nav-button mc-nav-profile"
        aria-label="My profile"
        title="My profile"
        onClick={onProfile}
      >
        <img
          src={profileImage || fallbackImage}
          alt=""
          onError={event => {
            if (
              event.currentTarget.src !== fallbackImage
            ) {
              event.currentTarget.src = fallbackImage;
            }
          }}
        />
      </button>
    </nav>
  );
}