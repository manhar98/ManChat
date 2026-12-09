const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {rejectLegacyWrite}=require('../middleware/legacyReadOnly');
test('reject plaintext write without next or side effects',()=>{let status,body; rejectLegacyWrite({}, {status(n){status=n;return this},json(b){body=b;return this}},()=>assert.fail('next called')); assert.equal(status,403);assert.equal(body.code,'LEGACY_CHAT_READ_ONLY');});
const routes=n=>fs.readFileSync(path.join(__dirname,'../routes',n+'.js'),'utf8');
for(const [name,method,url] of [['messageRoutes','post','/send'],['messageRoutes','post','/send-media'],['messageRoutes','post','/forward'],['messageRoutes','patch','/edit/:messageId'],['messageRoutes','patch','/reaction/:messageId'],['groupRoutes','post','/:groupId/messages'],['groupRoutes','post','/:groupId/send-media'],['groupRoutes','patch','/:groupId/messages/:messageId/edit'],['groupRoutes','patch','/:groupId/messages/:messageId/reaction']]) test(`${method} ${url} rejects before controller`,()=>assert.ok(routes(name).includes(`"${url}", protect, rejectLegacyWrite`)||routes(name).includes(`"${url}",\n  protect, rejectLegacyWrite`)));
test('legacy history and group management remain available',()=>{assert.ok(routes('messageRoutes').includes('router.get("/:userId", protect, getMessages)'));assert.ok(routes('groupRoutes').includes('router.get("/:groupId/messages", protect, getGroupMessages)'));assert.ok(routes('groupRoutes').includes('router.post("/:groupId/members", protect, addGroupMembers)'));});
