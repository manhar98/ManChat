'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
function patch(source) {
  let s = source.replace(/\r\n/g,'\n');
  function replace(old, next) {
    if (s.split(old).length !== 2) throw Error('Expected server.js anchor missing or duplicated; no update applied');
    s = s.replace(old, next);
  }
  replace('require("dotenv").config();\nconst dns = require("dns");', `require("dotenv").config({ quiet: true });
const { loadConfig } = require("./config/productionConfig");
const { listen, createShutdown } = require("./services/serverLifecycle");
let runtimeConfig;
try { runtimeConfig = loadConfig(); }
catch (error) { console.error(error.message); process.exit(1); }`);
  replace('dns.setServers(["8.8.8.8", "8.8.4.4"]);\nconst app = express();', `const app = express();
app.set("trust proxy", runtimeConfig.trustProxy);
let serving = false;`);
  replace('ready:()=>mongoose.connection.readyState===1', 'ready:()=>serving && mongoose.connection.readyState===1');
  replace('const origin = process.env.CLIENT_URL || "http://localhost:5173";', 'const origin = runtimeConfig.origin;');
  replace(`const PORT = process.env.PORT || 5000;
const startServer = async () => {
  try {
    await connectDB();
    await registerCallEvents.recoverStaleCalls();
    await registerGroupCallEvents.recoverStaleCalls();
    await require("./models/GroupVideoCall").init();
    await registerGroupVideoCallEvents.recoverStaleCalls();
    startStatusCleanup();
    server.listen(PORT, () => {
      console.log(\`Man Chat Server running on port \${PORT}\`);
      console.log("Socket.IO is ready");
    });
  } catch (error) {
    console.error("Server Startup Failed:", error.message);
    process.exit(1);
  }
};
startServer();`, `const PORT = runtimeConfig.port;
const lifecycle = createShutdown({ io, mongoose });
function stopServer(code = 0) {
  serving = false;
  void lifecycle.shutdown(code);
}
process.once("SIGTERM", () => stopServer());
process.once("SIGINT", () => stopServer());
const startServer = async () => {
  try {
    await connectDB();
    if (lifecycle.isStopping()) return;
    await registerCallEvents.recoverStaleCalls();
    await registerGroupCallEvents.recoverStaleCalls();
    await require("./models/GroupVideoCall").init();
    await registerGroupVideoCallEvents.recoverStaleCalls();
    if (lifecycle.isStopping()) return;
    await listen(server, PORT);
    server.on("error", () => { console.error("HTTP server error"); stopServer(1); });
    if (lifecycle.isStopping()) return;
    startStatusCleanup();
    serving = true;
    console.log(\`Man Chat Server running on port \${PORT}\`);
    console.log("Socket.IO is ready");
  } catch (error) {
    console.error(error?.code === "EADDRINUSE" ? "Server startup failed: port already in use" : "Server startup failed (check configuration and database)");
    stopServer(1);
  }
};
startServer();`);
  new vm.Script(s, { filename:'server.js' });
  return s;
}
function main() {
  const root = path.resolve(__dirname,'..');
  const file = path.join(root,'server.js');
  const original = fs.readFileSync(file,'utf8');
  const updated = patch(original);
  for (const relative of ['config/productionConfig.js','services/serverLifecycle.js']) {
    new vm.Script(fs.readFileSync(path.join(root,relative),'utf8'),{filename:relative});
  }
  const backup = file + '.step7f.bak';
  fs.copyFileSync(file,backup,fs.constants.COPYFILE_EXCL);
  const temp = file + '.step7f.tmp';
  fs.writeFileSync(temp,updated,{flag:'wx'});
  try { fs.renameSync(temp,file); } catch (error) { fs.unlinkSync(temp); throw error; }
  console.log('STEP 7F PATCH: APPLIED (server.js.step7f.bak created)');
}
if (require.main === module) { try { main(); } catch { console.error('STEP 7F PATCH FAILED: check file anchors, new modules, or existing backup; do not overwrite manually'); process.exitCode=1; } }
module.exports = { patch };
