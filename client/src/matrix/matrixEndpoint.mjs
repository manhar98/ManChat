// Staging helpers. No hosted connection is enabled by these functions.
export const LOCAL_SERVER_NAME = 'manchat.test';
export const LOCAL_MATRIX_ORIGIN = 'http://127.0.0.1:8008';
export function localCryptoPilotAllowed({dev, hostname, secure} = {}) {
  return dev === true && secure === true && ['localhost','127.0.0.1'].includes(hostname);
}
export function checkedServerName(name) {
  if (typeof name !== 'string' || !/^[a-zA-Z0-9.-]+(?::[0-9]+)?$/.test(name)) throw Error('Invalid Matrix server name');
  return name;
}
export function isMatrixUser(id, name = LOCAL_SERVER_NAME) {
  return typeof id === 'string' && /^@[^:\s]+:[a-zA-Z0-9.:-]+$/.test(id) && id.slice(id.indexOf(':') + 1) === checkedServerName(name);
}
export function isMatrixRoom(id, name = LOCAL_SERVER_NAME) {
  return typeof id === 'string' && /^![^:\s]+:[a-zA-Z0-9.:-]+$/.test(id) && id.slice(id.indexOf(':') + 1) === checkedServerName(name);
}
export function mediaId(uri, name = LOCAL_SERVER_NAME) {
  checkedServerName(name);
  const match = typeof uri === 'string' && /^mxc:\/\/([a-zA-Z0-9.:-]+)\/([A-Za-z0-9_-]{1,255})$/.exec(uri);
  if (!match || match[1] !== name) throw Error('Invalid local media URI');
  return match[2];
}
export function mediaDownloadUrl(origin, name, uri, {allowLocalHttp = false} = {}) {
  let u;
  try { u = new URL(origin); } catch { throw Error('Invalid Matrix media origin'); }
  if (u.username || u.password || u.search || u.hash || ![u.origin,u.origin+'/'].includes(origin) ||
    !(u.protocol === 'https:' || (allowLocalHttp === true && u.protocol === 'http:' && ['localhost','127.0.0.1'].includes(u.hostname)))) throw Error('Invalid Matrix media origin');
  return u.origin + '/_matrix/client/v1/media/download/' + encodeURIComponent(checkedServerName(name)) + '/' + mediaId(uri,name);
}
