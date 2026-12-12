const MAX_BYTES = 10 * 1024 * 1024;
const validId = v => typeof v === 'string' && /^[a-f0-9]{24}$/.test(v);
const id = v => typeof v === 'object' && v !== null ? String(v._id || v.id || '') : String(v || '');
export function validateVoiceFile(file) {
  if (!(file instanceof Blob) || !file.name || file.size < 1 || file.size > MAX_BYTES ||
      file.type.split(';')[0].trim().toLowerCase() !== 'audio/webm') throw Error('Invalid voice recording (WebM, up to 10 MB)');
  return file;
}
export async function sendNormalVoice({apiUrl, authToken, senderId, receiverId, file, signal, fetcher = fetch}) {
  if (!authToken || !validId(senderId) || !validId(receiverId) || senderId === receiverId) throw Error('Invalid session or contact');
  validateVoiceFile(file);
  const body = new FormData();
  body.append('mode','normal-voice'); body.append('receiverId',receiverId); body.append('text',''); body.append('file',file,file.name);
  const res = await fetcher(`${apiUrl.replace(/\/+$/, '')}/api/messages/normal/send-voice`, {method:'POST',headers:{Authorization:`Bearer ${authToken}`},body,credentials:'omit',cache:'no-store',redirect:'error',signal});
  if (!res.ok) {
    if (res.status === 401) throw Error('Please sign in again');
    if (res.status === 403) throw Error('Contact or session unavailable for messaging');
    if (res.status === 429) throw Error('Too many uploads. Try again later');
    if (res.status === 413) throw Error('Maximum file size is 10 MB');
    if (res.status === 400) throw Error('Invalid or unsupported voice recording');
    throw Error('Voice message not confirmed. Check history before retrying.');
  }
  const data = await res.json(), item = data?.data;
  if (res.status !== 201 || data.success !== true || !validId(id(item?._id)) || id(item.sender) !== senderId || id(item.receiver) !== receiverId || item.messageType !== 'audio' || item.isVoiceMessage !== true || typeof item.attachment?.publicId !== 'string' || !item.attachment.publicId) throw Error('Voice message not confirmed. Check history before retrying.');
  return item;
}
