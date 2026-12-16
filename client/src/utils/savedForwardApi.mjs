import { sendNormalText } from "./normalTextApi.mjs";
import { sendNormalMedia } from "./normalMediaApi.mjs";

const API = (
  import.meta.env.VITE_API_URL ||
  "http://localhost:5000"
).replace(/\/$/, "");

const validId = value =>
  typeof value === "string" &&
  /^[a-f0-9]{24}$/.test(value);

const MAX_BYTES = 10 * 1024 * 1024;

const allowedTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/webm",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

function getToken() {
  const token = localStorage.getItem("token");

  if (!token) {
    throw new Error("Please login again");
  }

  return token;
}

function checkSession(token, signal) {
  if (
    signal?.aborted ||
    localStorage.getItem("token") !== token
  ) {
    throw new Error("Session changed");
  }
}

// ======================================
// SEARCH MANCHAT CONTACTS
// ======================================

export async function searchForwardContacts(
  query,
  signal
) {
  const search = query.trim();

  if (!search) return [];

  if (search.length > 100) {
    throw new Error("Search query too long");
  }

  const token = getToken();

  const response = await fetch(
    `${API}/api/users/search?search=${encodeURIComponent(search)}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      signal,
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
    }
  );

  const data = await response.json().catch(() => ({}));

  checkSession(token, signal);

  if (
    !response.ok ||
    !data.success ||
    !Array.isArray(data.users)
  ) {
    throw new Error(
      data.message || "Could not search contacts"
    );
  }

  return data.users.filter(user =>
    validId(user._id)
  );
}

// ======================================
// DOWNLOAD ORIGINAL PRIVATE SAVED FILE
// ======================================

async function getForwardFile(item, token, signal) {
  if (!validId(item._id)) {
    throw new Error("Invalid saved message ID");
  }

  const attachment = item.attachment;

  if (
    !attachment ||
    !allowedTypes.has(attachment.mimeType) ||
    typeof attachment.fileName !== "string" ||
    !attachment.fileName
  ) {
    throw new Error("Unsupported forwarding file");
  }

  const response = await fetch(
    `${API}/api/saved-messages/download/${item._id}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      signal,
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
    }
  );

  if (!response.ok) {
    throw new Error("Could not retrieve saved file");
  }

  const blob = await response.blob();

  checkSession(token, signal);

  if (
    blob.size < 1 ||
    blob.size > MAX_BYTES ||
    blob.size !== attachment.fileSize
  ) {
    throw new Error("Invalid saved file size");
  }

  return new File(
    [blob],
    attachment.fileName,
    {
      type: attachment.mimeType,
    }
  );
}

// ======================================
// FORWARD SAVED MESSAGE TO NORMAL CHAT
// ======================================

export async function forwardSavedMessage({
  item,
  senderId,
  receiverId,
  signal,
}) {
  if (
    !item ||
    !validId(item._id) ||
    !validId(senderId) ||
    !validId(receiverId) ||
    senderId === receiverId
  ) {
    throw new Error("Invalid forwarding request");
  }

  const token = getToken();

  checkSession(token, signal);

  // Forward private text note
  if (item.messageType === "text") {
    return sendNormalText({
      apiUrl: API,
      authToken: token,
      senderId,
      receiverId,
      text: item.text,
      signal,
    });
  }

  // Forward supported media
  if (
    !["image", "video", "document"]
      .includes(item.messageType)
  ) {
    throw new Error(
      "This saved message type cannot be forwarded yet"
    );
  }

  const file = await getForwardFile(
    item,
    token,
    signal
  );

  checkSession(token, signal);

  return sendNormalMedia({
    apiUrl: API,
    authToken: token,
    senderId,
    receiverId,
    file,
    text: item.text || "",
    signal,
  });
}