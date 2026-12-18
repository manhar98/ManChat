'use strict';
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const path=require('node:path');

function newName(){return 'mc_pc_'+crypto.randomBytes(12).toString('hex')}
function guard(actual,expected){
 if(!/^mc_pc_[a-f0-9]{24}$/.test(expected)||actual!==expected)throw Error('Unexpected database');
}
async function cleanup(db,name,proof,allowed){
 guard(db.databaseName,name);
 const marker=await db.collection('mc_proof').findOne({_id:proof});
 if(!marker||marker.name!==name)throw Error('Missing marker');
 const names=(await db.listCollections({},{nameOnly:true}).toArray()).map(c=>c.name);
 if(names.some(n=>!allowed.has(n)))throw Error('Unexpected collection');
 for(const n of names)if(n!=='mc_proof')await db.collection(n).drop();
 await db.collection('mc_proof').drop();
}
module.exports={guard,newName,cleanup};
if(require.main===module)main().catch(()=>{console.error('CHECK FAILED: verify server dependencies');process.exitCode=1});
async function main(){
 process.chdir(path.join(__dirname,'..'));
 const mongoose=require('mongoose');
 require('dotenv').config({quiet:true});
 const uri=process.env.MONGO_URI;
 const name=newName(),proof=crypto.randomBytes(24).toString('hex');
 const allowed=new Set(['mc_proof']);
 let db,owned=false,stage='configuration',ok=false;
 try{
  if(!uri||mongoose.connection.readyState!==0)throw Error();
  if(process.argv.includes('--google-dns')){
   const dns=require('node:dns');
   dns.setServers(['8.8.8.8','8.8.4.4']);dns.promises.setServers(['8.8.8.8','8.8.4.4']);
   console.log('DNS: Google for this Node process only');
  }
  stage='isolated connection';
  await mongoose.connect(uri,{dbName:name,autoCreate:false,autoIndex:false,serverSelectionTimeoutMS:15000});
  db=mongoose.connection.db;
  guard(db.databaseName,name);
  stage='transaction capability';
  const hello=await db.admin().command({hello:1});
  if(!hello.setName&&hello.msg!=='isdbgrid')throw Error();
  stage='database isolation';
  if((await db.listCollections({},{nameOnly:true}).toArray()).length)throw Error();
  console.log('TEST DATABASE:',name);
  await db.collection('mc_proof').insertOne({_id:proof,name});
  owned=true;
  stage='model initialization';
  const User=require('../models/User'),Message=require('../models/Message'),State=require('../models/PersonalChatState');
  for(const model of [User,Message,State]){
   assert.equal(model.db.db,db);
   allowed.add(model.collection.name);
   await model.createCollection();
  }
  const {handler}=require('../services/personalChatActions');
  const {getRecentChats,getMessages}=require('../controllers/messageController');
  const transaction=(fn,opts)=>mongoose.connection.transaction(fn,opts);
  const manage=handler({User,Message,State,transaction});
  const [A,B,C]=[1,2,3].map(()=>new mongoose.Types.ObjectId());
  const events=[];
  const app={get:key=>key==='io'?{to:room=>({emit:(event,payload)=>events.push({room,event,payload})})}:null};
  async function call(fn,owner,peer,action,expected=200){
   let status=200,result;
   await fn({user:{_id:owner},params:{peer:String(peer),userId:String(peer)},body:{action},app},
    {set(){return this},status(n){status=n;return this},json(x){result=x;return this}});
   assert.equal(status,expected);
   assert.equal(result.success,expected===200);
   return result;
  }
  const rows=who=>call(getRecentChats,who,B);
  const history=async (a,b)=>(await call(getMessages,a,b)).messages;
  const includes=(list,id)=>list.some(x=>String(x._id)===String(id));
  const send=(sender,receiver,text)=>Message.create({sender,receiver,text,starredBy:[sender,receiver]});
  const prefs=id=>User.findById(id).select('+pinnedChats +archivedChats').lean();
  const step=label=>{stage=label;console.log('CHECK',label)};
  step('three synthetic accounts and private histories');
  await User.insertMany([A,B,C].map((id,i)=>({_id:id,name:'Fixture '+i,phone:'test-'+String(id),password:crypto.randomBytes(24).toString('hex'),isPhoneVerified:true,isBlocked:false})));
  await send(A,B,'one');await send(B,A,'two');await send(A,C,'separate');
  assert.equal((await history(A,B)).length,2);
  assert.ok(includes((await rows(A)).contacts,B));
  step('unknown conversation rejected');
  await call(manage,C,B,'delete',404);
  assert.equal(events.length,0);
  step('clear keeps one empty row and the peer copy');
  await call(manage,A,B,'clear');
  const empty=(await rows(A)).chats.filter(c=>String(c._id)===String(B));
  assert.equal(empty.length,1);assert.equal(empty[0].lastMessage,'');assert.equal(empty[0].unreadCount,0);
  assert.equal((await history(A,B)).length,0);
  const peer=await history(B,A);
  assert.equal(peer.length,2);assert.ok(peer.every(m=>m.isStarred));
  assert.equal(await Message.countDocuments({starredBy:A,$or:[{sender:B},{receiver:B}]}),0);
  assert.equal((await history(A,C))[0].text,'separate');
  step('delete and restore contact without changing messages');
  await send(B,A,'new');
  await call(manage,A,B,'remove');
  assert.ok(!includes((await rows(A)).contacts,B));
  assert.ok(includes((await rows(B)).contacts,A));
  assert.equal((await history(A,B))[0].text,'new');
  await call(manage,A,B,'add');
  assert.ok(includes((await rows(A)).contacts,B));
  step('transaction rollback after a forced write failure');
  await User.updateOne({_id:A},{$set:{pinnedChats:[{user:B}],archivedChats:[{user:C}]}});
  const before=events.length;
  let forced=false;
  const failing=handler({User,Message,transaction,State:{updateOne:async()=>{forced=true;throw Error('test rollback')}}});
  await call(failing,A,B,'delete',503);
  assert.ok(forced);assert.equal(events.length,before);
  assert.equal((await history(A,B)).length,1);assert.equal((await prefs(A)).pinnedChats.length,1);
  step('delete removes pin, keeps contact and unrelated archive');
  await call(manage,A,B,'delete');
  const result=await rows(A);
  assert.ok(!includes(result.chats,B)&&includes(result.contacts,B));
  const user=await prefs(A);
  assert.equal(user.pinnedChats.length,0);assert.equal(String(user.archivedChats[0].user),String(C));
  assert.equal((await history(A,B)).length,0);assert.equal((await history(B,A)).length,3);
  step('new message returns once and old messages stay hidden');
  await send(B,A,'back');
  assert.equal((await rows(A)).chats.filter(c=>String(c._id)===String(B)).length,1);
  assert.deepEqual((await history(A,B)).map(x=>x.text),['back']);
  step('archive cleanup and removed contact preference');
  await User.updateOne({_id:A},{$push:{archivedChats:{user:B}}});
  await call(manage,A,B,'remove');await call(manage,A,B,'delete');
  assert.deepEqual((await prefs(A)).archivedChats.map(c=>String(c.user)),[String(C)]);
  await send(B,A,'again');
  const final=await rows(A);
  assert.ok(includes(final.chats,B)&&!includes(final.contacts,B));
  assert.equal((await history(B,A)).length,5);
  assert.equal(events.length,6);
  assert.ok(events.every(e=>e.room===String(A)&&e.event==='personal_list_changed'));
  ok=true;
 }catch(e){
  console.error('FAILED STAGE:',stage,'CODE:',String(e.code||e.name).replace(/[^a-zA-Z0-9_]/g,'').slice(0,45));
  if(e.code==='ERR_ASSERTION'&&typeof e.actual==='number'&&typeof e.expected==='number')console.error('Actual',e.actual,'Expected',e.expected);
  process.exitCode=1;
 }finally{
  if(owned){
   try{await cleanup(db,name,proof,allowed);console.log('TEMPORARY COLLECTIONS REMOVED')}
   catch{console.error('CLEANUP INCOMPLETE. Review temporary database only:',name);process.exitCode=1}
  }
  await mongoose.disconnect();
 }
 if(ok&&!process.exitCode)console.log('PERSONAL CHAT DATABASE CHECKS PASS');
}
