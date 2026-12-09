'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {manageIndexes,sameKey,plan}=require('../services/databaseIndexes');
function fixture(names=['messages','groupmessages','users','groups'],existing=[]){
 const writes=[];
 return {writes,db:{listCollections:()=>({toArray:async()=>names.map(name=>({name}))}),collection:name=>({listIndexes:()=>({toArray:async()=>existing.filter(i=>i.collection===name)}),createIndex:async key=>writes.push({name,key})})}};
}
test('default mode never writes',async()=>{const f=fixture();assert.equal((await manageIndexes(f.db)).length,8);assert.equal(f.writes.length,0);});
test('explicit apply creates only planned indexes',async()=>{const f=fixture();await manageIndexes(f.db,{apply:true});assert.equal(f.writes.length,plan.length);assert.deepEqual(f.writes.map(x=>x.key),plan.map(x=>x[1]));});
test('existing key pattern skipped',async()=>{const f=fixture(undefined,[{collection:'messages',key:plan[0][1]}]);const r=await manageIndexes(f.db,{apply:true});assert.equal(f.writes.length,7);assert.match(r[0].status,/existing/);});
test('missing collections skipped',async()=>{const f=fixture(['users']);await manageIndexes(f.db,{apply:true});assert.equal(f.writes.length,3);assert.ok(f.writes.every(x=>x.name==='users'));});
test('compound key order and direction matter',()=>{assert.equal(sameKey({a:1,b:-1},{b:-1,a:1}),false);assert.equal(sameKey({a:1},{a:-1}),false);assert.equal(sameKey({a:1},{a:1}),true);});
test('database errors propagate',async()=>{const f=fixture();f.db.collection=()=>({listIndexes:()=>({toArray:async()=>[]}),createIndex:async()=>{throw Error('failure');}});await assert.rejects(manageIndexes(f.db,{apply:true}),/failure/);});
