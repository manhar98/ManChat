// Local educational test module only. Not a messaging protocol.
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', {fatal:true});
const aad = encoder.encode('manchat-local-encryption-lab-v1');
const MAX = 65536;
function checkKey(key) {
  if (key?.type !== 'secret' || key.algorithm?.name !== 'AES-GCM' || key.algorithm?.length !== 256 || key.extractable !== false) throw new Error('Expected non-extractable AES-256-GCM key');
}
function encode(bytes) {return btoa(Array.from(bytes, b => String.fromCharCode(b)).join(''));}
function decode(value, max) {
  if(typeof value !== 'string' || value.length > Math.ceil(max/3)*4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error('Invalid encoding');
  const bytes = Uint8Array.from(atob(value), c=>c.charCodeAt(0));
  if(bytes.length > max || encode(bytes)!==value) throw new Error('Invalid encoding');
  return bytes;
}
export async function createLabKey(crypto=globalThis.crypto) {
  return crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function encryptLabMessage(key, message, crypto=globalThis.crypto) {
  checkKey(key);
  if(typeof message !== 'string' || message.length > MAX) throw new Error('Invalid message');
  const bytes=encoder.encode(message);
  if(bytes.length>MAX || decoder.decode(bytes)!==message) throw new Error('Invalid message');
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},key,bytes);
  return {version:1,algorithm:'AES-256-GCM',iv:encode(iv),ciphertext:encode(new Uint8Array(ciphertext))};
}
export async function decryptLabMessage(key, envelope, crypto=globalThis.crypto) {
  checkKey(key);
  if(!envelope || envelope.version!==1 || envelope.algorithm!=='AES-256-GCM' || Object.keys(envelope).sort().join(',')!=='algorithm,ciphertext,iv,version') throw new Error('Invalid envelope');
  const iv=decode(envelope.iv,12), ciphertext=decode(envelope.ciphertext,MAX+16);
  if(iv.length!==12 || ciphertext.length<16) throw new Error('Invalid envelope');
  const plaintext=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},key,ciphertext);
  return decoder.decode(plaintext);
}
