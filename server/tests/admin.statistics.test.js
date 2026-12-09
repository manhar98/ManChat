const test=require('node:test'),assert=require('node:assert/strict');
const {getStatistics}=require('../services/adminStatistics');
const now=new Date('2026-12-07T12:00:00Z');
function fixture(){const calls=[];const model=(n)=>({countDocuments(f){calls.push(f);return {maxTimeMS(){return this},exec:async()=>n};}});const User=model(4);User.aggregate=p=>{calls.push(p);return {option(){return this},exec:async()=>[{_id:'2026-12-07',count:2}]}};return {models:{User,Group:model(3),Message:model(5),GroupMessage:model(6)},calls};}
test('counts and UTC growth',async()=>{const {models}=fixture();const s=await getStatistics(models,now);assert.equal(s.totalMessages,11);assert.equal(s.todayRegistrations,2);assert.equal(s.growth.length,30);assert.equal(s.growth[0].date,'2026-11-08');assert.equal(s.growth[0].count,0);});
test('only count queries and grouped registration dates',async()=>{const {models,calls}=fixture();await getStatistics(models,now);assert.ok(calls.some(x=>x.isOnline?.$ne===true));assert.ok(calls.some(x=>x.isBlocked===true));assert.ok(calls.some(x=>Array.isArray(x)&&x[1].$group.count.$sum===1));});
test('database error rejects rather than inventing zeros',async()=>{const {models}=fixture();models.Group.countDocuments=()=>{throw Error('db')};await assert.rejects(getStatistics(models,now));});
