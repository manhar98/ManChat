'use strict';
function listen(server, port) {
  return new Promise((resolve, reject) => {
    const cleanup = () => { server.off('error', failed); server.off('listening', started); };
    const failed = err => { cleanup(); reject(err); };
    const started = () => { cleanup(); resolve(); };
    server.once('error', failed);
    server.once('listening', started);
    try { server.listen(port, '0.0.0.0'); } catch (err) { failed(err); }
  });
}
function createShutdown({ io, mongoose, exit = code => process.exit(code), log = console.info, timeoutMs = 20000 }) {
  let stopping = false;
  async function shutdown(code = 0) {
    if (stopping) return;
    stopping = true;
    log('ManChat shutting down');
    const timer = setTimeout(() => exit(1), timeoutMs);
    try {
      // Socket.IO closes the underlying HTTP listener too.
      await new Promise((resolve, reject) => {
        try { io.close(resolve); } catch (err) { reject(err); }
      });
      await mongoose.disconnect();
    } catch { code = 1; }
    finally { clearTimeout(timer); exit(code); }
  }
  return { shutdown, isStopping: () => stopping };
}
module.exports = { listen, createShutdown };
