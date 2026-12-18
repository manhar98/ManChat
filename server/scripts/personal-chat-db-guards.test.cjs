const test=require('node:test'),a=require('node:assert/strict');
const {guard,newName,cleanup}=require('./personal-chat-db-check.cjs');
const name=newName(),proof='fixture',allowed=new Set(['mc_proof','messages']);
function fixture(valid=true,extra=false){
 const removed=[];
 return {removed,databaseName:name,collection:n=>({findOne:async()=>valid?{name}:null,drop:async()=>removed.push(n)}),
 listCollections:()=>({toArray:async()=>[...allowed,...(extra?['other']:[])].map(name=>({name}))})};
}
test('unique temporary names within Atlas length limit',()=>{a.notEqual(name,newName());a.equal(name.length,30);guard(name,name)});
test('reject ordinary and mismatched databases',()=>{a.throws(()=>guard('manchat','manchat'));a.throws(()=>guard(newName(),name))});
test('missing marker prevents cleanup',async()=>{const db=fixture(false);await a.rejects(cleanup(db,name,proof,allowed));a.deepEqual(db.removed,[])});
test('unexpected collection prevents cleanup',async()=>{const db=fixture(true,true);await a.rejects(cleanup(db,name,proof,allowed));a.deepEqual(db.removed,[])});
test('marker removed last',async()=>{const db=fixture();await cleanup(db,name,proof,allowed);a.deepEqual(db.removed,['messages','mc_proof'])});
