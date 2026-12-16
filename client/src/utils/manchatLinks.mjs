// Linkify plain text only. Never parse message text as HTML.
export const MANCHAT_PUBLIC_URL = "https://man-chat-hhw2.vercel.app/";
export const INVITE_TEXT = "Join me on ManChat! " + MANCHAT_PUBLIC_URL;
const URL_PATTERN = /(^|[\s([{<"“‘])((?:https?:\/\/|www\.)[^\s<>"“”‘’\x00-\x1f\x7f-\x9f]+)/giu;
function peelPunctuation(value) {
  let end = value.length;
  while (end > 0) {
    const c = value[end - 1];
    if (/[.,!?;:]/u.test(c)) { end--; continue; }
    const pair = {")":"(","]":"[","}":"{"}[c];
    if (pair) {
      const chars = [...value.slice(0,end)];
      if (chars.filter(x=>x===c).length > chars.filter(x=>x===pair).length) {
        end--; continue;
      }
    }
    break;
  }
  return value.slice(0,end);
}
export function safeHref(value) {
  if (typeof value !== "string" || !/^(?:https?:\/\/|www\.)/i.test(value) ||
      /[\\\s\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/u.test(value)) return null;
  try {
    const url = new URL(/^www\./i.test(value) ? "https://" + value : value);
    if (!["http:","https:"].includes(url.protocol) || !url.hostname ||
        url.username || url.password) return null;
    return url.href;
  } catch { return null; }
}
export function splitMessageLinks(text) {
  if (typeof text !== "string" || !text) return [];
  const result = [];
  let cursor = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const start = match.index + match[1].length;
    const label = peelPunctuation(match[2]);
    const href = safeHref(label);
    if (!href) continue;
    if (start > cursor) result.push({text:text.slice(cursor,start)});
    result.push({text:label,href});
    cursor = start + label.length;
  }
  if (cursor < text.length) result.push({text:text.slice(cursor)});
  return result;
}
