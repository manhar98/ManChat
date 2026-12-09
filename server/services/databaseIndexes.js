'use strict';
// Additive indexes only. Never drop, sync, or alter existing indexes.
const plan = [
 ['messages', {sender:1,receiver:1,createdAt:-1,_id:-1}],
 ['messages', {sender:1,createdAt:-1,_id:-1}],
 ['messages', {receiver:1,createdAt:-1,_id:-1}],
 ['groupmessages', {group:1,createdAt:-1,_id:-1}],
 ['users', {createdAt:-1,_id:-1}],
 ['users', {isBlocked:1,createdAt:-1,_id:-1}],
 ['users', {isOnline:1,createdAt:-1,_id:-1}],
 ['groups', {isActive:1,createdAt:-1,_id:-1}]
];
const sameKey = (a,b) => JSON.stringify(Object.entries(a))===JSON.stringify(Object.entries(b));
async function manageIndexes(db,{apply=false}={}) {
 const names=new Set((await db.listCollections({}, {nameOnly:true}).toArray()).map(c=>c.name));
 const results=[];
 for(const [collection,key] of plan){
  if(!names.has(collection)){results.push({collection,key,status:'missing collection'});continue;}
  const coll=db.collection(collection);
  const existing=await coll.listIndexes().toArray();
  if(existing.some(i=>sameKey(i.key,key))){results.push({collection,key,status:'existing key pattern (review options)'});continue;}
  if(apply) await coll.createIndex(key);
  results.push({collection,key,status:apply?'created':'planned'});
 }
 return results;
}
module.exports={manageIndexes,sameKey,plan};
