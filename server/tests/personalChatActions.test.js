const test=require('node:test'),a=require('node:assert/strict');
const {handler,mergeLists}=require('../services/personalChatActions');
const owner='a'.repeat(24),peer='b'.repeat(24),person={_id:peer,name:'Test',phone:'123',profilePicture:'pic'};
const row={...person,lastMessage:'Hi'};
test('clear retains one empty row and no duplicate after a new message',()=>{
 const state=[{peer,keepEmpty:true,contact:true}];
 const empty=mergeLists([],state,[person]);
 a.equal(empty.rows[0].lastMessage,'');a.equal(empty.rows[0].unreadCount,0);
 a.deepEqual(mergeLists([row],state,[person]).rows,[row]);
});
test('delete removes row, preserves contact and permits new conversation',()=>{
 const state=[{peer,keepEmpty:false,contact:true}];
 const result=mergeLists([],state,[person]);
 a.equal(result.rows.length,0);a.deepEqual(Object.keys(result.contacts[0]),['_id','name','phone']);
 a.deepEqual(mergeLists([row],state,[person]).rows,[row]);
});
test('removing a contact keeps history and stays removed when messages arrive',()=>{
 const state=[{peer,contact:false}];
 a.deepEqual(mergeLists([row],state,[]),{rows:[row],contacts:[]});
 a.equal(mergeLists([row],[],[]).contacts.length,1);
});
function fixture({visible=true,fail=false}={}){
 const log=[],session={};
 const exists=ok=>()=>({session:s=>{a.equal(s,session);return ok}});
 const write=kind=>async (filter,update,opts)=>{
   a.equal(opts.session,session);log.push({kind,filter,update});return {matchedCount:1};
 };
 const fn=handler({
   Message:{exists:exists(visible),updateMany:write('messages')},
   State:{exists:exists(false),updateOne:write('state')},
   User:{exists:exists(true),updateOne:write('user')},
   transaction:async cb=>{const ok=await cb(session);if(fail)throw Error();return ok}
 });
 return {log,async run(action,id=owner,target=peer,extra={}){
  let status=200;
  await fn({params:{peer:target},user:{_id:id},body:{action,...extra},app:{get:()=>({to:room=>({emit:()=>log.push({kind:'event',room})})})}},
   {set(){},status(n){status=n;return this},json(){}});
  return status;
 }};
}
test('only the two directions, owner only, no physical removal',async()=>{
 const x=fixture();a.equal(await x.run('clear'),200);
 a.deepEqual(x.log.map(v=>v.kind),['messages','state','event']);
 a.deepEqual(x.log[0].filter,{$or:[{sender:owner,receiver:peer},{sender:peer,receiver:owner}],deletedFor:{$ne:owner}});
 a.deepEqual(x.log[0].update,{$addToSet:{deletedFor:owner},$pull:{starredBy:owner}});
 a.equal(x.log[1].update.$set.keepEmpty,true);a.equal(x.log[2].room,owner);
});
test('delete unpins and unarchives only for the owner',async()=>{
 const x=fixture();a.equal(await x.run('delete'),200);
 a.deepEqual(x.log[1].filter,{_id:owner});
 a.deepEqual(x.log[1].update,{$pull:{pinnedChats:{user:peer},archivedChats:{user:peer}}});
 a.equal(x.log[2].update.$set.keepEmpty,false);
});
test('add and remove touch only personal state',async()=>{
 for(const action of ['add','remove']){
 const x=fixture();a.equal(await x.run(action),200);
 a.deepEqual(x.log.map(v=>v.kind),['state','event']);
 a.deepEqual(x.log[0].update,{$set:{contact:action==='add'}});
 }
});
test('reject self, forged owner, bad ID, no user and unknown actions',async()=>{
 const x=fixture();
 for(const args of [['clear',owner,owner],['clear',owner,peer,{owner:peer}],['delete',owner,'bad'],['clear',''],['all']])
 a.equal(await x.run(...args),args[1]===''?401:400);
 a.equal(x.log.length,0);
});
test('unknown pair cannot be cleared',async()=>{
 const x=fixture({visible:false});a.equal(await x.run('clear'),404);a.equal(x.log.length,0);
});
test('failed transaction does not emit a success event',async()=>{
 const x=fixture({fail:true});a.equal(await x.run('delete'),503);a.equal(x.log.some(v=>v.kind==='event'),false);
});
