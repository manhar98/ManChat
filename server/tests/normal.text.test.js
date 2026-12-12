const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {createNormalTextGuard} = require('../middleware/normalTextGuard');
const a='a'.repeat(24), b='b'.repeat(24);
async function run({body={mode:'normal',receiverId:b,text:'hello'},sender=a,active=true,blocked=false,json=true,fail=false}={}) {
  let next=0,status,calls=0;
  const guard=createNormalTextGuard({activeReceiver:async()=>{calls++;if(fail)throw Error('db');return active;},isEitherBlocked:async()=>blocked});
  const req={body,user:{_id:sender},is:()=>json};
  const res={set(k,v){assert.equal(k,'Cache-Control');assert.equal(v,'no-store');},status(n){status=n;return this;},json(){return this;}};
  await guard(req,res,()=>next++);return {next,status,calls};
}
test('explicit normal text reaches controller',async()=>assert.deepEqual(await run(),{next:1,status:undefined,calls:1}));
test('requires login and explicit mode',async()=>{assert.equal((await run({sender:''})).status,401);assert.equal((await run({body:{receiverId:b,text:'hello'}})).status,400);});
test('rejects forged sender, encrypted payload and invalid text before database',async()=>{for(const body of [{mode:'normal',receiverId:b,text:'x',senderId:a},{mode:'encrypted',receiverId:b,text:'x'},{mode:'normal',receiverId:b,text:' '},{mode:'normal',receiverId:b,text:'x'.repeat(5001)},{mode:'normal',receiverId:a,text:'x'},{mode:'normal',receiverId:{},text:'x'}])assert.deepEqual(await run({body}),{next:0,status:400,calls:0});});
test('rejects inactive and blocked contacts',async()=>{assert.equal((await run({active:false})).status,403);assert.equal((await run({blocked:true})).status,403);});
test('database failure is closed',async()=>assert.equal((await run({fail:true})).status,503));
test('route keeps authentication and rate limiting before controller, legacy route unchanged',()=>{const route=fs.readFileSync(require('node:path').join(__dirname,'../routes/messageRoutes.js'),'utf8');assert.match(route,/router\.post\("\/normal\/send", protect, normalTextLimit, normalTextGuard, sendMessage\)/);assert.match(route,/router\.post\("\/send", protect, rejectLegacyWrite\)/);});
