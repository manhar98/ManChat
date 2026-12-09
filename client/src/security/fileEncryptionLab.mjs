// Local educational file encryption only; not a live messaging protocol.
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const aad = new TextEncoder().encode('manchat-file-lab-v1');
const magic = Uint8Array.of(77, 67, 70, 1);
function checkKey(key) {
  if (key?.type !== 'secret' || key.algorithm?.name !== 'AES-GCM' || key.algorithm.length !== 256 || key.extractable !== false) throw new Error('Invalid file key');
}
function checkBytes(bytes, min, max) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < min || bytes.byteLength > max) throw new Error('Invalid file size or type');
}
export async function createFileLabKey(crypto = globalThis.crypto) {
  return crypto.subtle.generateKey({name:'AES-GCM', length:256}, false, ['encrypt','decrypt']);
}
// Binary envelope: 4-byte magic/version, 12-byte IV, ciphertext including 16-byte tag.
// No filename, MIME type or other metadata is included.
export async function encryptLabFile(key, bytes, crypto = globalThis.crypto) {
  checkKey(key); checkBytes(bytes, 0, MAX_FILE_BYTES);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},key,bytes));
  const output = new Uint8Array(16 + encrypted.length);
  output.set(magic); output.set(iv,4); output.set(encrypted,16);
  return output;
}
export async function decryptLabFile(key, envelope, crypto = globalThis.crypto) {
  checkKey(key); checkBytes(envelope,32,MAX_FILE_BYTES+32);
  if (!magic.every((value,index)=>envelope[index]===value)) throw new Error('Invalid file envelope');
  try {
    return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:envelope.slice(4,16),additionalData:aad,tagLength:128},key,envelope.slice(16)));
  } catch { throw new Error('FILE_DECRYPTION_FAILED'); }
}
export async function encryptLabBlob(key, blob, crypto = globalThis.crypto) {
  if (!(blob instanceof Blob) || blob.size > MAX_FILE_BYTES) throw new Error('Invalid file size or type');
  const envelope = await encryptLabFile(key,new Uint8Array(await blob.arrayBuffer()),crypto);
  return new Blob([envelope],{type:'application/octet-stream'});
}
export async function decryptLabBlob(key, blob, crypto = globalThis.crypto) {
  if (!(blob instanceof Blob) || blob.size < 32 || blob.size > MAX_FILE_BYTES+32) throw new Error('Invalid file size or type');
  const bytes = await decryptLabFile(key,new Uint8Array(await blob.arrayBuffer()),crypto);
  return new Blob([bytes],{type:'application/octet-stream'});
}
