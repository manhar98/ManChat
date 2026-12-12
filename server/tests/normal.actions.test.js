const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');
const {createNormalTextGuard}=require('../middleware/normalTextGuard');const {createNormalActionGuard}=require('../middleware/normalActionGuard');
const a='a'.repeat(24),b='b'.repeat(24),c='c'.repeat(24),d='d'.repeat(24);
async function run(action='edit',opts={}){
 let next=0,status,lookups=0,checked=[];
 const body=action==='edit'?{mode:'normal',text:'hi'}:{mode:'normal',messageId:c,receiverId:d};
 const guard=createNormalActionGuard({action,findVisible:async()=>{lookups++;if(opts.fail)throw Error('DB');return Object.hasOwn(opts,'row')?opts.row:{sender:a,receiver:b,messageType:'text'};},activeReceiver:async target=>{checked.push(target);return target!==opts.inactive;},isEitherBlocked:async(_,target)=>target===opts.blocked});
 await guard({user:{_id:a},params:{messageId:c},is:()=>true,body,...opts.req},{set(k,v){assert.equal(k,'Cache-Control');assert.equal(v,'no-store');},status(n){status=n;return this},json(){return this}},()=>next++);
 return {next,status,lookups,checked};
}
test('edit only own visible text',async()=>{assert.equal((await run()).next,1);for(const row of [null,{sender:b,receiver:a},{sender:b,receiver:d},{sender:a,receiver:b,attachment:{}},{sender:a,receiver:b,isDeletedForEveryone:true}])assert.equal((await run('edit',{row})).status,404);});
test('forward checks both source peer and destination',async()=>{assert.deepEqual((await run('forward',{row:{sender:b,receiver:a}})).checked,[b,d]);for(const blocked of [b,d])assert.equal((await run('forward',{blocked})).status,403);assert.equal((await run('forward',{inactive:d})).status,403);});
test('malformed input and spoofing denied before lookup',async()=>{for(const body of [{mode:'encrypted',text:'hi'},{mode:'normal',text:' '},{mode:'normal',text:'hi',sender:a}])assert.deepEqual(await run('edit',{req:{body}}),{next:0,status:400,lookups:0,checked:[]});assert.equal((await run('forward',{req:{body:{mode:'normal',messageId:c,receiverId:a}}})).status,400);assert.equal((await run('edit',{req:{user:null}})).status,401);});
test('database failure stops edit and forward',async()=>{for(const action of ['edit','forward'])assert.equal((await run(action,{fail:true})).status,503);});
test('reply accepts only explicit valid optional reference',async()=>{for(const [replyTo,expected] of [[c,1],[{},0],[null,0],['x',0]]){let next=0;await createNormalTextGuard({activeReceiver:async()=>true,isEitherBlocked:async()=>false})({user:{_id:a},is:()=>true,body:{mode:'normal',receiverId:b,text:'reply',replyTo}},{set(){},status(){return this},json(){return this}},()=>next++);assert.equal(next,expected);}});
test('actual reply controller scopes lookup to visible same-conversation text',async()=>{
 const source=fs.readFileSync(path.join(__dirname,'../controllers/messageController.js'),'utf8');let query,writes=0,status;const module={exports:{}};
 const deps={'../services/personalMessageNotification':{queuePersonalNotification(){}},mongoose:{isValidObjectId:()=>true},'../models/User':{findById:()=>({select:async()=>({_id:b})})},'../models/Message':{findOne:async q=>{query=q;return null;},create:async()=>{writes++;}},'../utils/contactPrivacy':{}};
 vm.runInNewContext(source,{require:n=>{assert.ok(n in deps,n);return deps[n]},module,console:{error(){}}});
 await module.exports.sendMessage({body:{mode:'normal',receiverId:b,text:'hi',replyTo:c},user:{_id:a}}, {status(n){status=n;return this},json(){return this}});
 assert.equal(status,404);assert.equal(writes,0);assert.equal(query._id,c);assert.equal(query.attachment,null);assert.equal(query.deletedFor.$ne,a);assert.equal(query.isDeletedForEveryone.$ne,true);assert.deepEqual(JSON.parse(JSON.stringify(query.$or)),[{sender:a,receiver:b},{sender:b,receiver:a}]);assert.ok(query.$and);
});
test('routes preserve legacy block and authenticated delete',()=>{const s=fs.readFileSync(path.join(__dirname,'../routes/messageRoutes.js'),'utf8');assert.match(s,/router\.patch\("\/normal\/edit\/:messageId", protect, normalTextLimit, normalEditGuard, editMessage\)/);assert.match(s,/router\.post\("\/normal\/forward", protect, normalTextLimit, normalForwardGuard, forwardMessage\)/);assert.match(s,/"\/delete-for-me\/:messageId",\s*protect,\s*deleteForMe/);assert.match(s,/"\/delete-for-everyone\/:messageId",\s*protect,\s*deleteForEveryone/);});
