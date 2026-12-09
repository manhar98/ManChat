export const BASE_URL = 'http://127.0.0.1:8008';
export async function checkHomeserver(fetcher = globalThis.fetch) {
  const response = await fetcher(`${BASE_URL}/_matrix/client/versions`, {cache:'no-store', credentials:'omit', redirect:'error', signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw new Error('Homeserver unavailable');
  const data = await response.json();
  if (!Array.isArray(data.versions) || !data.versions.some(v => typeof v === 'string' && /^v1\.\d+$/.test(v))) throw new Error('Unsupported Matrix API');
  return data.versions.filter(v => typeof v === 'string');
}
// Disposable test device only. Never use a real account or send messages here.
export async function checkCrypto({createClient, username, password, secure = globalThis.isSecureContext}) {
  if (!secure) throw new Error('Secure browser context required');
  if (!['alice','bob'].includes(username) || typeof password !== 'string' || !password) throw new Error('Use a disposable test account');
  const auth = createClient({baseUrl:BASE_URL});
  let client;
  try {
    const result = await auth.loginRequest({type:'m.login.password',identifier:{type:'m.id.user',user:username},password,initial_device_display_name:'ManChat disposable crypto probe'});
    client = createClient({baseUrl:BASE_URL,accessToken:result.access_token,userId:result.user_id,deviceId:result.device_id});
    if (result.user_id !== `@${username}:manchat.test` || !result.device_id || !result.access_token) throw new Error('Unexpected identity');
    await client.initRustCrypto({useIndexedDB:false});
    if (!client.getCrypto()) throw new Error('Crypto unavailable');
    return true;
  } finally {
    if (client) { try { await client.logout(); } finally { client.stopClient(); } }
  }
}
