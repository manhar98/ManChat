const MAX_BYTES = 10 * 1024 * 1024;
const types = new Map([
  ["image/jpeg", "image"], ["image/png", "image"], ["image/webp", "image"], ["image/gif", "image"],
  ["video/mp4", "video"], ["video/webm", "video"], ["application/pdf", "document"],
  ["audio/mpeg", "audio"], ["audio/mp3", "audio"], ["audio/wav", "audio"], ["audio/x-wav", "audio"],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "document"],
  ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "document"],
]);
export const MEDIA_ACCEPT = [...types.keys()].join(",");
export function validateNormalFile(file) {
  if (!(file instanceof Blob) || typeof file.name !== "string" || !file.name || file.size < 1 || file.size > MAX_BYTES)
    throw Error("Select a file up to 10 MB");
  const kind = types.get(file.type.split(";")[0].trim().toLowerCase());
  if (!kind) throw Error("Choose a photo, video, MP3, WAV, PDF, DOCX or XLSX file");
  return kind;
}
const id = value => typeof value === "object" && value !== null ? String(value._id || value.id || "") : String(value || "");
const validId = value => typeof value === "string" && /^[a-f0-9]{24}$/.test(value);
export async function sendNormalMedia({ apiUrl, authToken, senderId, receiverId, text = "", file, signal, fetcher = fetch }) {
  if (!authToken || !validId(senderId) || !validId(receiverId) || senderId === receiverId ||
      typeof text !== "string" || text.length > 5000) throw Error("Invalid caption or session");
  const kind = validateNormalFile(file);
  const body = new FormData();
  body.append("mode", "normal"); body.append("receiverId", receiverId); body.append("text", text.trim());
  body.append("file", file, file.name);
  const res = await fetcher(`${apiUrl.replace(/\/+$/, "")}/api/messages/normal/send-media`, {
    method: "POST", headers: { Authorization: `Bearer ${authToken}` }, body,
    credentials: "omit", cache: "no-store", redirect: "error", signal,
  });
  if (!res.ok) {
    if (res.status === 401) throw Error("Please sign in again");
    if (res.status === 403) throw Error("Contact or session unavailable for messaging");
    if (res.status === 429) throw Error("Too many uploads. Try again later");
    if (res.status === 413) throw Error("Maximum file size is 10 MB");
    if (res.status === 400) throw Error("Invalid or unsupported file");
    throw Error("Upload not confirmed. Check chat history before retrying.");
  }
  const data = await res.json(), item = data?.data;
  if (res.status !== 201 || data.success !== true || !validId(id(item?._id)) || id(item.sender) !== senderId ||
      id(item.receiver) !== receiverId || item.messageType !== kind || item.isVoiceMessage === true ||
      typeof item.attachment?.publicId !== "string" || !item.attachment.publicId ||
      (text.trim() && item.text !== text.trim())) throw Error("Upload not confirmed. Check chat history before retrying.");
  return item;
}
