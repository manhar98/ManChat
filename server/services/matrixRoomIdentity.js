'use strict';
function serverName(env = process.env) {
  const name = env.MATRIX_SERVER_NAME || (env.NODE_ENV === 'production' ? '' : 'manchat.test');
  if (typeof name !== 'string' || !/^[a-zA-Z0-9.-]+(?::[0-9]+)?$/.test(name)) throw Error('Invalid Matrix server name configuration');
  return name;
}
function matches(id, pattern, env) {
  const name = serverName(env);
  return typeof id === 'string' && pattern.test(id) && id.slice(id.indexOf(':') + 1) === name;
}
function localRoom(id, env) { return matches(id, /^![A-Za-z0-9_-]{1,200}:[a-zA-Z0-9.:-]+$/, env); }
function localUser(id, env) { return matches(id, /^@[^:\s]+:[a-zA-Z0-9.:-]+$/, env); }
module.exports = {serverName,localRoom,localUser};
