const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createNormalGroupGuard}=require('../middleware/normalGroupGuard');
const user='a'.repeat(24),group='b'.repeat(24),message='c'.repeat(24);
function run(action,body,patch={}){let status=200,next=false;const req={user:{_id:user},params:{groupId:group,messageId:message},body,is:()=>true,...patch};const res={set(){},status(n){status=n;return this},json(){return this}};createNormalGroupGuard(action)(req,res,()=>next=true);return {status,next};}
test('explicit normal text and reply accepted',()=>{assert.deepEqual(run('send',{mode:'normal',text:'hello',replyTo:message}),{status:200,next:true});});
test('missing auth, invalid ids and non JSON rejected',()=>{assert.equal(run('send',{mode:'normal',text:'hi'},{user:null}).status,401);assert.equal(run('edit',{mode:'normal',text:'hi'},{params:{groupId:group,messageId:'x'}}).status,400);assert.equal(run('send',{mode:'normal',text:'hi'},{is:()=>false}).status,400);});
test('mode and strict body reject spoofing and ciphertext',()=>{for(const body of [{text:'hi'},{mode:'encrypted',text:'hi'},{mode:'normal',text:'hi',sender:user},{mode:'normal',text:'hi',ciphertext:'abc'},{mode:'normal',text:'hi',replyTo:{}},null,[]])assert.equal(run('send',body).status,400);});
test('invalid and oversized text rejected',()=>{for(const text of [' ','x'.repeat(5001),5,{}])assert.equal(run('send',{mode:'normal',text}).status,400);});
test('edit and allowed reaction accepted; unknown reaction rejected',()=>{assert.equal(run('edit',{mode:'normal',text:'edited'}).next,true);for(const emoji of ['👍','❤️','😂','😮','😢','🙏'])assert.equal(run('reaction',{mode:'normal',emoji}).next,true);assert.equal(run('reaction',{mode:'normal',emoji:'🔥'}).status,400);});
test('routes guard and rate limit before original group controllers; legacy remains blocked',()=>{const s=fs.readFileSync(path.join(__dirname,'../routes/groupRoutes.js'),'utf8');for(const [method,url,guard,controller] of [['post','/:groupId/normal/messages','normalGroupSendGuard','sendGroupMessage'],['patch','/:groupId/normal/messages/:messageId/edit','normalGroupEditGuard','editGroupMessage'],['patch','/:groupId/normal/messages/:messageId/reaction','normalGroupReactionGuard','reactToGroupMessage']])assert.ok(s.includes(`router.${method}("${url}", protect, normalGroupLimit, ${guard}, ${controller});`));assert.ok(s.includes('router.post("/:groupId/messages", protect, rejectLegacyWrite);'));assert.ok(s.includes('router.post("/:groupId/send-media", protect, rejectLegacyWrite);'));});
const vm=require('node:vm');
function controllerFixture({member=true,allowed=true,queueThrows=false}={}){
  let creates=0,filterSeen,notified=0;
  const groupDoc={_id:group,members:[{user,role:'member',joinedAt:new Date(0)}]};
  const q=v=>({lean:async()=>v,select(){return this;}});
  const Group={findOne:f=>{filterSeen=f;return q(member?groupDoc:null);},exists:async()=>allowed,findOneAndUpdate:()=>q(groupDoc)};
  const GroupMessage={create:async input=>{creates++;return {...input,_id:message,createdAt:new Date(),populate:async()=>{}};}};
  const module={exports:{}};
  const deps={'../services/groupMessageNotification':{queueGroupNotification(){if(queueThrows)throw Error('mock');}},mongoose:{Types:{ObjectId:function(x){return {toString:()=>x};}},isValidObjectId:()=>true},'../models/Group':Group,'../models/GroupMessage':GroupMessage};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../controllers/groupController.js'),'utf8'),{module,require:n=>deps[n]||{},console:{error(){}},Date});
  return {async send(){let status=200,body;const res={status(n){status=n;return this;},json(b){body=b;return this;}};await module.exports.sendGroupMessage({user:{_id:user},params:{groupId:group},body:{mode:'normal',text:'hi'},app:{get:()=>({to:()=>({emit(){notified++;}})})}},res);return {status,body,creates,filterSeen,notified};}};
}
test('actual send controller checks membership and admin-only sending filter',async()=>{const r=await controllerFixture().send();assert.equal(r.status,201);assert.equal(r.creates,1);assert.equal(String(r.filterSeen['members.user']),user);assert.equal(r.filterSeen.isActive,true);assert.equal(r.filterSeen.$or[0]['settings.onlyAdminsCanSend'],false);assert.equal(r.filterSeen.$or[1].members.$elemMatch.role,'admin');});
test('actual controller denies missing membership and changed permission without creating',async()=>{const a=await controllerFixture({member:false}).send();assert.equal(a.status,404);assert.equal(a.creates,0);const b=await controllerFixture({allowed:false}).send();assert.equal(b.status,403);assert.equal(b.creates,0);});
test('notification exception does not turn committed group send into failure',async()=>{const r=await controllerFixture({queueThrows:true}).send();assert.equal(r.status,201);assert.equal(r.creates,1);assert.equal(r.notified,1);});
