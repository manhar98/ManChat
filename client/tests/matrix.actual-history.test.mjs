import test from 'node:test';import assert from 'node:assert/strict';
import {historyRows,searchHistory,loadOlder} from '../src/matrix/actualHistory.mjs';
const pair={own:'@alice:manchat.test',peer:'@bob:manchat.test'},id='!r:manchat.test';
function ev(o={}){return {getRoomId:()=>o.room??id,getId:()=>o.id??'$1',getSender:()=>o.sender??pair.peer,getWireType:()=>o.wire??'m.room.encrypted',getType:()=>o.locked?'m.room.encrypted':'m.room.message',getContent:()=>({msgtype:'m.text',body:o.text??'કેમ છો Hello'}),isDecryptionFailure:()=>!!o.locked,isRedacted:()=>!!o.redacted,status:o.status,getTs:()=>1};}
const room=(events=[],token='next')=>({roomId:id,oldState:{paginationToken:token},getLiveTimeline:()=>({getEvents:()=>events})});
test('deduplicates encrypted events',()=>assert.equal(historyRows(room([ev(),ev()]),pair).length,1));
test('rejects plaintext, foreign room, foreign sender and pending',()=>assert.deepEqual(historyRows(room([ev({wire:'m.room.message'}),ev({room:'!other'}),ev({sender:'@evil:manchat.test'}),ev({status:'sending'})]),pair),[]));
test('redacted duplicate removes prior row',()=>assert.deepEqual(historyRows(room([ev(),ev({redacted:true})]),pair),[]));
test('local multilingual search excludes locked events',()=>{const rows=historyRows(room([ev(),ev({id:'$2',locked:true})]),pair);assert.equal(searchHistory(rows,'HELLO').length,1);assert.equal(searchHistory(rows,'કેમ').length,1);assert.equal(searchHistory(rows,'waiting').length,0);});
test('pagination checks mapping before and after, requests 30',async()=>{let calls=0;const r=room([ev()]);const result=await loadOlder({client:{scrollback:async(x,n)=>{assert.equal(x,r);assert.equal(n,30);r.oldState.paginationToken=null;}},id,pair,refresh:async()=>{calls++;return pair;},validate:async()=>r});assert.equal(calls,2);assert.equal(result.end,true);assert.equal(result.rows.length,1);});
test('changed mapping rejects before publishing history',async()=>{let calls=0;await assert.rejects(loadOlder({client:{scrollback:async()=>{}},id,pair,refresh:async()=>++calls===1?pair:{...pair,peer:'@charlie:manchat.test'},validate:async()=>room()}),/changed/);});
test('end of history does not request more',async()=>{const result=await loadOlder({client:{scrollback:async()=>assert.fail()},id,pair,refresh:async()=>pair,validate:async()=>room([],null)});assert.equal(result.end,true);});
