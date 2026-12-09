import test from 'node:test';import assert from 'node:assert/strict';
import {historyEntry,formatDuration,mergeHistory,filterHistory,fetchHistory} from '../src/utils/groupCallHistory.mjs';
const group='a'.repeat(24),user='b'.repeat(24),host='c'.repeat(24);
const call={_id:'1',group,host,status:'ended',connectedAt:'2026-12-06',duration:125,participants:[{user:host,status:'left',joinedAt:'2026-12-06'},{user,status:'missed'}]};
test('missed is personal, not global',()=>{assert.equal(historyEntry(call,user).status,'Missed');assert.equal(historyEntry(call,host).status,'Completed');});
test('direction',()=>{assert.equal(historyEntry(call,user).direction,'Incoming');assert.equal(historyEntry(call,host).direction,'Outgoing');});
test('declined distinct from missed',()=>assert.equal(historyEntry({...call,participants:[{user,status:'declined'}]},user).status,'Declined'));
test('active and nonparticipant hidden',()=>{assert.equal(historyEntry({...call,status:'active'},user),null);assert.equal(historyEntry(call,'other'),null);});
test('duration formats',()=>{assert.equal(formatDuration(125),'02:05');assert.equal(formatDuration(3661),'1:01:01');assert.equal(formatDuration(-5),'00:00');});
test('deduplication and filter',()=>{const row=historyEntry(call,user);assert.equal(mergeHistory([row],[row]).length,1);assert.equal(filterHistory([row],'Missed').length,1);assert.equal(filterHistory([row],'Outgoing').length,0);});
test('API authorization, page and response',async()=>{const result=await fetchHistory({api:'http://localhost:5000',groupId:group,userId:user,token:'test',page:2,fetcher:async(url,opts)=>{assert.match(url,/history\?page=2$/);assert.equal(opts.headers.Authorization,'Bearer test');return {ok:true,json:async()=>({success:true,data:[call,{...call,group:'other'}],hasMore:true})};}});assert.equal(result.rows.length,1);assert.equal(result.hasMore,true);});
test('API rejects unauthorized',async()=>assert.rejects(fetchHistory({api:'',groupId:group,userId:user,token:'test',fetcher:async()=>({ok:false,status:403,json:async()=>({message:'Denied'})})}),/Denied/));

test('unanswered outgoing call is not completed',()=>assert.equal(historyEntry({...call,connectedAt:null,duration:0},host).status,'Not answered'));
