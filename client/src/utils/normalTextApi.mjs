const id = value => typeof value === "object" && value !== null ? String(value._id || value.id || "") : String(value || "");
const validId = value => typeof value === "string" && /^[a-f0-9]{24}$/.test(value);
export async function sendNormalText({ apiUrl, authToken, senderId, receiverId, text, replyTo, signal, fetcher = fetch }) {
  if (!authToken || !validId(senderId) || !validId(receiverId) || senderId === receiverId ||
      (replyTo !== undefined && !validId(replyTo)) || typeof text !== "string" || !text.trim() || text.length > 5000) throw Error("Invalid message or session");
  const res = await fetcher(`${apiUrl.replace(/\/+$/, "")}/api/messages/normal/send`, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
    body: JSON.stringify({ mode: "normal", receiverId, text: text.trim(), ...(replyTo ? { replyTo } : {}) }),
    credentials: "omit", cache: "no-store", redirect: "error", signal,
  });
  if (!res.ok) {
    if (res.status === 401) throw Error("Please sign in again");
    if (res.status === 403) throw Error("Contact or session unavailable for messaging");
    if (res.status === 429) throw Error("Too many messages. Try again later");
    throw Error("Message not confirmed. Check chat history before retrying.");
  }
  const data = await res.json(), item = data?.data;
  if (res.status !== 201 || data.success !== true || !validId(id(item?._id)) || id(item.sender) !== senderId || id(item.receiver) !== receiverId || item.text !== text.trim() || (replyTo && id(item.replyTo) !== replyTo)) {
    throw Error("Message not confirmed. Check chat history before retrying.");
  }
  return item;
}
