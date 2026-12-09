const {test}=require('node:test'),a=require('node:assert/strict');const s=require('../services/adminReports');const actor='a'.repeat(24),target='b'.repeat(24);const body={target,kind:'user',reason:'spam'};
test('reporter derived from authenticated actor',()=>a.deepEqual(s.submission(actor,body),{...body,reporter:actor,status:'pending'}));
test('self report and spoofed fields rejected',()=>{a.throws(()=>s.submission(actor,{...body,target:actor}));a.throws(()=>s.submission(actor,{...body,reporter:target}));});
test('invalid IDs and reasons rejected',()=>{a.throws(()=>s.submission(actor,{...body,target:'x'}));a.throws(()=>s.submission(actor,{...body,reason:'text'}));});
test('bounded page and status',()=>{a.deepEqual(s.query({page:'2',status:'all'}),{page:2,filter:{}});a.throws(()=>s.query({page:1001}));a.throws(()=>s.query({status:{$ne:1}}));});
test('terminal state transitions protected',()=>{a.deepEqual(s.transition('reviewed'),['pending']);a.deepEqual(s.transition('resolved'),['pending','reviewed']);a.throws(()=>s.transition('pending'));});
test('atomic update includes prior status condition',async()=>{let filter;const Model={findOneAndUpdate(f,u){filter=f;a.equal(u.$set.reviewedBy,actor);return {select(){return {lean:async()=>null}}}}};a.equal(await s.update(Model,target,actor,'dismissed'),null);a.deepEqual(filter,{_id:target,status:{$in:['pending','reviewed']}});});
