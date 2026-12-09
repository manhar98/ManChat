import test from 'node:test';
import assert from 'node:assert/strict';
import {createGroupVideoMesh} from '../src/utils/groupVideoWebRTC.js';
const id=n=>String(n).padStart(24,'0');
class Stream{tracks=[];getTracks(){return this.tracks}addTrack(t){this.tracks.push(t)}removeTrack(t){this.tracks=this.tracks.filter(x=>x!==t)}}
const track=()=>({kind:'video',enabled:true,stop(){this.stopped=true}});
function fixture(){const pcs=[],stream=new Stream(),old=track();stream.addTrack(old);const socket={connected:true,on(){},off(){},timeout(){return this},emit(e,d,cb){cb(null,{success:true})}};class PC{senders=[];constructor(){pcs.push(this)}addTrack(t){this.senders.push({track:t,async replaceTrack(n){if(this.fail)throw Error('failure');this.track=n}})}getSenders(){return this.senders}async createOffer(){return {sdp:'offer',type:'offer'}}async setLocalDescription(d){this.localDescription=d}close(){}}const mesh=createGroupVideoMesh({socket,callId:id(9),userId:id(1),localStream:stream,PeerConnection:PC,Stream});mesh.updateParticipants({callId:id(9),status:'active',participants:[1,2,3].map(n=>({user:id(n),status:'joined'}))});return {pcs,stream,old,mesh}}
test('switch replaces every sender and stops old device',async()=>{const f=fixture(),next=track();await f.mesh.replaceLocalTrack('video',next);assert.ok(f.pcs.every(p=>p.senders[0].track===next));assert.deepEqual(f.stream.getTracks(),[next]);assert.ok(f.old.stopped);f.mesh.close()});
test('failure rolls back earlier senders',async()=>{const f=fixture();f.pcs[1].senders[0].fail=true;await assert.rejects(f.mesh.replaceLocalTrack('video',track()));assert.ok(f.pcs.every(p=>p.senders[0].track===f.old));assert.deepEqual(f.stream.getTracks(),[f.old]);assert.ok(!f.old.stopped);f.mesh.close()});
test('closed call rejects device replacement',async()=>{const f=fixture();f.mesh.close();await assert.rejects(f.mesh.replaceLocalTrack('video',track()));});
test('wrong track kind rejected',async()=>{const f=fixture();await assert.rejects(f.mesh.replaceLocalTrack('audio',track()));f.mesh.close()});
