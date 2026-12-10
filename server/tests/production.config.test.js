'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {loadConfig} = require('../config/productionConfig');
const {listen,createShutdown} = require('../services/serverLifecycle');
const prod = {NODE_ENV:'production',PORT:'10000',CLIENT_URL:'https://example.invalid',MANCHAT_TRUST_PROXY:'0',MONGO_URI:'mongodb+srv://example.invalid/test',JWT_SECRET:'a'.repeat(40),RATE_LIMIT_KEY_SECRET:'b'.repeat(64),MANCHAT_RATE_LIMIT_STORE:'mongo',MONGO_GOOGLE_DNS:'false',SMS_SEND_ENABLED:'true',SMS_DAILY_PHONE_LIMIT:'5',SMS_DAILY_IP_LIMIT:'30',SMS_DAILY_GLOBAL_LIMIT:'200',MSG91_AUTH_KEY:'test',MSG91_WIDGET_ID:'test',MSG91_WIDGET_TOKEN:'test',CLOUDINARY_CLOUD_NAME:'test',CLOUDINARY_API_KEY:'test',CLOUDINARY_API_SECRET:'test'};
test('local defaults preserve current origin and port',()=>assert.deepEqual(loadConfig({}),{production:false,port:5000,origin:'http://localhost:5173',trustProxy:false}));
test('production accepts exact HTTPS origin and explicit proxy disabled',()=>assert.equal(loadConfig(prod).trustProxy,false));
test('explicit proxy hop count supported',()=>assert.equal(loadConfig({...prod,MANCHAT_TRUST_PROXY:'2'}).trustProxy,2));
for (const [name,values] of Object.entries({PORT:['0','65536','abc'],CLIENT_URL:['http://example.invalid','https://example.invalid/','https://example.invalid/path','https://user@example.invalid','*'],MANCHAT_TRUST_PROXY:[undefined,'true','-1','6'],MONGO_URI:[undefined,'http://secret.invalid'],JWT_SECRET:['short'],RATE_LIMIT_KEY_SECRET:[undefined,'bad'],MANCHAT_RATE_LIMIT_STORE:['memory'],MONGO_GOOGLE_DNS:['true'],SMS_SEND_ENABLED:[undefined,'yes'],SMS_DAILY_PHONE_LIMIT:['0','1.5'],SMS_DAILY_IP_LIMIT:[undefined],SMS_DAILY_GLOBAL_LIMIT:['1000000'],MSG91_AUTH_KEY:[undefined],MSG91_WIDGET_ID:[undefined],MSG91_WIDGET_TOKEN:[undefined],CLOUDINARY_API_SECRET:[undefined]})) {
  test(`reject invalid ${name} without revealing value`,()=>{for(const v of values)assert.throws(()=>loadConfig({...prod,[name]:v}),{message:`Invalid or missing configuration: ${name}`});});
}
test('SMS disabled does not require provider credentials',()=>assert.doesNotThrow(()=>loadConfig({...prod,SMS_SEND_ENABLED:'false',MSG91_AUTH_KEY:undefined,MSG91_WIDGET_ID:undefined,MSG91_WIDGET_TOKEN:undefined})));
test('listen rejects occupied port without unhandled event',async()=>{const first=http.createServer(),second=http.createServer();await listen(first,0);try{await assert.rejects(listen(second,first.address().port),{code:'EADDRINUSE'});}finally{await new Promise(r=>first.close(r));}});
test('shutdown closes socket server then database, only once',async()=>{const calls=[];const s=createShutdown({io:{close(cb){calls.push('io');cb();}},mongoose:{async disconnect(){calls.push('db');}},exit:c=>calls.push(c),log:()=>{}});await s.shutdown();await s.shutdown();assert.deepEqual(calls,['io','db',0]);assert.equal(s.isStopping(),true);});
test('shutdown reports database failure',async()=>{let code;const s=createShutdown({io:{close(cb){cb();}},mongoose:{async disconnect(){throw Error('private');}},exit:c=>{code=c;},log:()=>{}});await s.shutdown();assert.equal(code,1);});
test('patch refuses unexpected server file',()=>assert.throws(()=>require('../scripts/apply-step7f.cjs').patch('const x = 1;'),/anchor/));
test('patch matches supplied server anchors and preserves unrelated code',()=>{
  const input = `require("dotenv").config();
const dns = require("dns");
dns.setServers(["8.8.8.8", "8.8.4.4"]);
const app = express();
const monitoring = require("./middleware/securityMonitoring").createMonitoring({ready:()=>mongoose.connection.readyState===1});
const origin = process.env.CLIENT_URL || "http://localhost:5173";
// unrelated Socket.IO and Matrix code remains intact
const PORT = process.env.PORT || 5000;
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
startServer();`;
  const {patch}=require('../scripts/apply-step7f.cjs');
  const updated=patch(input.replace(/\n/g,'\r\n'));
  assert.match(updated,/app\.set\("trust proxy", runtimeConfig\.trustProxy\)/);
  assert.match(updated,/unrelated Socket.IO and Matrix code remains intact/);
  assert.match(updated,/registerGroupVideoCallEvents\.recoverStaleCalls/);
  assert.doesNotMatch(updated,/dns\.setServers/);
  assert.throws(()=>patch(updated),/anchor/);
});
