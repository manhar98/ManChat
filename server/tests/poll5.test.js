const test=require('node:test'),assert=require('node:assert/strict');
const {handlers,parsePoll}=require('../services/poll5');
const sender='a'.repeat(24),receiver='b'.repeat(24),id='c'.repeat(24);
const source='📊 ક્યારે? | આજે | કાલે';
function fixture(){
 const msg={sender,receiver,text:source};
 let events=0;
 const Message={findOne(f){
  assert.equal(f._id,id);assert.equal(f.messageType,'text');
  return {select:()=>({lean:async()=>f.$or.some(o=>Object.entries(o).every(([k,v])=>msg[k]===v))&&!msg.deleted&&!msg.hidden?{...msg}:null})};
 },async updateOne(f,u){
  if((msg.poll5?.revision??null)!==f['poll5.revision']||f.text!==msg.text)return {matchedCount:0};
  msg.poll5=u.$set.poll5;return {matchedCount:1};
 }};
 const run=handlers({Message,User:{exists:async()=>true},isEitherBlocked:async()=>!!msg.blocked});
 const io={to(){return this},emit(event,payload){assert.equal(event,'poll5_changed');assert.deepEqual(payload,{id});events++}};
 async function request(who,choice,version='0'){
  let status=200,data;
  await run({user:{_id:who},params:{id},method:choice===undefined?'GET':'POST',body:{choice,version,source},app:{get:()=>io}},
  {set(){},status(n){status=n;return this},json(d){data=d}});
  return {status,data,events};
 }
 return {request,msg};
}
test('client and server parse the same polls',async()=>{
 const client=await import('../../client/src/utils/poll5.mjs');
 for(const s of [source,'hello','📊 x | A | a','📊 x | a','📊 x | 1 | 2 | 3 | 4 | 5 | 6 | 7','📊 x | a | b\n'])assert.deepEqual(client.parsePoll(s),parsePoll(s));
 assert.equal(parsePoll(source).options.length,2);
});
test('reject duplicate, malformed or excessive options',()=>{
 for(const s of ['📊 x | A | a','📊 x | a','📊 x | 1 | 2 | 3 | 4 | 5 | 6 | 7','📊 x | a | b\n','📊 x | a | '+'b'.repeat(81)])assert.equal(parsePoll(s),null);
});
test('both vote, change and withdraw',async()=>{
 const {request}=fixture();
 assert.deepEqual((await request(sender,0)).data.counts,[1,0]);
 assert.deepEqual((await request(sender,0)).data.counts,[1,0]);
 assert.deepEqual((await request(receiver,0)).data.counts,[2,0]);
 assert.deepEqual((await request(sender,1)).data.counts,[1,1]);
 const r=await request(receiver,null);assert.deepEqual(r.data.counts,[0,1]);assert.equal(r.events,5);
});
test('third party, blocked and deleted access',async()=>{
 const {request,msg}=fixture();
 assert.equal((await request('d'.repeat(24),1)).status,404);
 msg.blocked=true;assert.equal((await request(sender,1)).status,403);
 msg.blocked=false;msg.deleted=true;assert.equal((await request(receiver)).status,404);
});
test('stale edit and invalid choices',async()=>{
 const {request,msg}=fixture();
 for(const i of [-1,2,0.5,'0',{}])assert.equal((await request(sender,i)).status,400);
 await request(sender,1);msg.editedAt=new Date(123);
 assert.equal((await request(receiver,1)).status,409);
 assert.deepEqual((await request(sender)).data.counts,[0,0]);
});
test('simultaneous updates never silently overwrite the other voter',async()=>{
 const {request}=fixture();
 const both=await Promise.all([request(sender,0),request(receiver,1)]);
 for(const [i,r] of both.entries())if(r.status===409)await request([sender,receiver][i],i);
 assert.deepEqual((await request(sender)).data.counts,[1,1]);
});
