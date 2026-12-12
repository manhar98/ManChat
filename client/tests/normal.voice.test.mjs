import test from 'node:test';
import assert from 'node:assert/strict';
import {File} from 'node:buffer';
import {sendNormalVoice,validateVoiceFile} from '../src/utils/normalVoiceApi.mjs';
import {createVoiceRecorder,MAX_RECORD_MS} from '../src/utils/normalVoiceRecorder.mjs';
const a='a'.repeat(24),b='b'.repeat(24),c='c'.repeat(24);
const file=new File(['audio'],'voice.webm',{type:'audio/webm'});
const args={apiUrl:'https://api.example.invalid',authToken:'test',senderId:a,receiverId:b,file};
const item={_id:c,sender:a,receiver:b,messageType:'audio',isVoiceMessage:true,attachment:{publicId:'private/id'}};
const response=(x=item,status=201)=>({ok:status===201,status,json:async()=>({success:true,data:x})});
test('voice explicit request; no untrusted sender or caption; no redirect',async()=>assert.deepEqual(await sendNormalVoice({...args,fetcher:async(url,o)=>{assert.equal(url,'https://api.example.invalid/api/messages/normal/send-voice');assert.equal(o.headers.Authorization,'Bearer test');assert.equal(o.body.get('mode'),'normal-voice');assert.equal(o.body.get('text'),'');assert.equal(o.body.get('receiverId'),b);assert.equal(o.body.has('senderId'),false);assert.equal(o.redirect,'error');assert.equal(o.cache,'no-store');return response();}}),item));
test('bad file or invalid session never sends',async()=>{for(const extra of [{file:new File(['x'],'x.mp4',{type:'video/mp4'})},{file:new File([],'x.webm',{type:'audio/webm'})},{receiverId:a},{authToken:''}]) await assert.rejects(sendNormalVoice({...args,...extra,fetcher:()=>assert.fail('network')}));assert.throws(()=>validateVoiceFile(new File([new Uint8Array(10*1024*1024+1)],'x.webm',{type:'audio/webm'})));});
test('wrong participant, type, flag or attachment rejects success',async()=>{for(const extra of [{receiver:a},{messageType:'video'},{isVoiceMessage:false},{attachment:null}]) await assert.rejects(sendNormalVoice({...args,fetcher:async()=>response({...item,...extra})}),/not confirmed/);});
test('network and provider errors never retry',async()=>{for(const status of [401,403,429,413,500,0]){let n=0;await assert.rejects(sendNormalVoice({...args,fetcher:async()=>{n++;if(!status)throw Error('network');return response(item,status);}}));assert.equal(n,1);}});
function fixture(extra={}) {
 let stopped=0,requests=0,r;const states=[],files=[],errors=[],timers=new Map();let n=0;
 const stream={getTracks:()=>[{stop:()=>stopped++}]};
 class Recorder {static isTypeSupported(t){return t==='audio/webm;codecs=opus';}constructor(s,o){assert.equal(s,stream);assert.equal(o.mimeType,'audio/webm;codecs=opus');r=this;this.state='inactive';}start(){this.state='recording';}stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['voice'])});this.onstop?.();}}
 const rec=createVoiceRecorder({secure:true,mediaDevices:{getUserMedia:async o=>{requests++;assert.deepEqual(o,{audio:true,video:false});return stream;}},Recorder,FileCtor:File,onState:s=>states.push(s),onFile:f=>files.push(f),onError:e=>errors.push(e),setTimer:(fn,ms)=>{timers.set(++n,{fn,ms});return n;},clearTimer:id=>timers.delete(id),...extra});
 return {rec,states,files,errors,timers,stream,get stopped(){return stopped},get requests(){return requests},get r(){return r}};
}
test('record stop produces preview only and releases tracks',async()=>{const f=fixture();await f.rec.start();assert.deepEqual(f.states,['requesting','recording']);assert.equal(f.files.length,0);f.rec.stop();assert.equal(f.files.length,1);assert.equal(f.files[0].type,'audio/webm');assert.equal(f.stopped,1);assert.equal(f.timers.size,0);assert.deepEqual(f.states,['requesting','recording','stopping','idle']);});
test('cancel active recording discards chunks and releases mic',async()=>{const f=fixture();await f.rec.start();f.rec.cancel();assert.equal(f.files.length,0);assert.equal(f.stopped,1);assert.equal(f.timers.size,0);});
test('late permission after cancellation stops mic without recording',async()=>{let resolve;const f=fixture({mediaDevices:{getUserMedia:()=>new Promise(r=>resolve=r)}});const p=f.rec.start();f.rec.cancel();resolve(f.stream);await p;assert.equal(f.stopped,1);assert.equal(f.files.length,0);assert.equal(f.r,undefined);});
test('unsupported or insecure environment never requests microphone',async()=>{const f=fixture({secure:false});await f.rec.start();assert.equal(f.requests,0);assert.equal(f.errors.length,1);});
test('permission denial returns to idle',async()=>{const f=fixture({mediaDevices:{getUserMedia:async()=>{throw Error('denied')}}});await f.rec.start();assert.equal(f.states.at(-1),'idle');assert.equal(f.errors.length,1);assert.equal(f.files.length,0);});
test('auto-stop at 2 minutes creates draft, not send',async()=>{const f=fixture();await f.rec.start();[...f.timers.values()].find(x=>x.ms===MAX_RECORD_MS).fn();assert.equal(f.files.length,1);assert.equal(f.stopped,1);});
test('over-limit recording is discarded; no draft',async()=>{const f=fixture();await f.rec.start();f.r.ondataavailable({data:new Blob([new Uint8Array(10*1024*1024+1)])});assert.equal(f.files.length,0);assert.equal(f.stopped,1);assert.equal(f.errors.length,1);});
test('duplicate starts do not acquire another mic',async()=>{const f=fixture();await f.rec.start();await f.rec.start();assert.equal(f.requests,1);f.rec.cancel();});
