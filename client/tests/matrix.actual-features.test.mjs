import test from 'node:test';import assert from 'node:assert/strict';import {targets,contentFor,operate} from '../src/matrix/actualFeatures.mjs';
const t={id:'$a',sender:'alice',body:'hello'};
const event=(over={})=>({getId:()=>'$a',getSender:()=> 'alice',getRoomId:()=> '!r',getWireType:()=> 'm.room.encrypted',getType:()=> 'm.room.message',isDecryptionFailure:()=>false,getContent:()=>({msgtype:'m.text',body:'hello'}),...over});
const room=(events=[event()])=>({roomId:'!r',getLiveTimeline:()=>({getEvents:()=>events})});
test('reply relation',()=>assert.equal(contentFor('reply',t,'hi','bob')['m.relates_to']['m.in_reply_to'].event_id,'$a'));
test('edit own only',()=>{assert.throws(()=>contentFor('edit',t,'new','bob'));assert.equal(contentFor('edit',t,'new','alice')['m.new_content'].body,'new');});
test('forward copy and reaction text',()=>{assert.equal(contentFor('forward',t,'','bob').body,'Forwarded copy: hello');assert.throws(()=>contentFor('reaction',t,'bad','bob'));assert.match(contentFor('reaction',t,'👍','bob').body,/👍/);});
test('filters plaintext and edits',()=>assert.deepEqual(targets(room([event({getWireType:()=> 'm.room.message'}),event({getRelation:()=>({rel_type:'m.replace'})}),event({getSender:()=> 'unknown'})]),['alice']),[]));
test('redacted target removed',()=>assert.deepEqual(targets(room([event(),event({isRedacted:()=>true})]),['alice']),[]));
function ctx(){return {id:'!r',own:'alice',members:['alice'],isCurrent:()=>true,guard:async()=>room(),client:{sendEvent:async()=>({event_id:'$b'}),fetchRoomEvent:async()=>({type:'m.room.encrypted',content:{ciphertext:'x'}}),redactEvent:async()=>{}}};}
test('send confirms ciphertext and rejects plaintext response',async()=>{const c=ctx();assert.match(await operate(c,'reply','$a','hi'),/confirmed/);c.client.fetchRoomEvent=async()=>({type:'m.room.message',content:{body:'hi'}});await assert.rejects(operate(c,'reply','$a','hi'),/do not retry/);});
test('guard failure blocks send',async()=>{const c=ctx();c.guard=async()=>{throw Error('blocked');};c.client.sendEvent=()=>assert.fail();await assert.rejects(operate(c,'reply','$a','hi'),/blocked/);});
test('own redaction only',async()=>{const c=ctx();assert.match(await operate(c,'delete','$a',''),/Redaction/);c.own='bob';await assert.rejects(operate(c,'delete','$a',''),/own/);});
