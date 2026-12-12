import test from 'node:test';
import assert from 'node:assert/strict';
import {File} from 'node:buffer';
import {sendNormalMedia,validateNormalFile} from '../src/utils/normalMediaApi.mjs';
const a='a'.repeat(24),b='b'.repeat(24),c='c'.repeat(24);
const file=new File(['abc'],'test.png',{type:'image/png'});
const args={apiUrl:'https://api.example.invalid/',authToken:'test',senderId:a,receiverId:b,text:' caption ',file};
const item={_id:c,sender:a,receiver:b,text:'caption',messageType:'image',isVoiceMessage:false,attachment:{publicId:'private/id'}};
const response=(data=item,status=201)=>({ok:status===201,status,json:async()=>({success:true,data})});
test('normal multipart request, token only in header, browser sets boundary',async()=>{
 const r=await sendNormalMedia({...args,fetcher:async(url,o)=>{
  assert.equal(url,'https://api.example.invalid/api/messages/normal/send-media');assert.equal(o.method,'POST');assert.deepEqual(o.headers,{Authorization:'Bearer test'});
  assert.equal(o.redirect,'error');assert.equal(o.credentials,'omit');assert.equal(o.cache,'no-store');assert.equal(o.body.get('mode'),'normal');assert.equal(o.body.get('receiverId'),b);assert.equal(o.body.get('text'),'caption');assert.equal(o.body.get('file').name,'test.png');assert.equal(o.body.has('senderId'),false);return response();}});assert.deepEqual(r,item);
});
test('valid images videos and documents',()=>{for(const [type,kind] of [['image/jpeg','image'],['video/mp4','video'],['video/webm','video'],['application/pdf','document'],['application/vnd.openxmlformats-officedocument.wordprocessingml.document','document'],['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','document']])assert.equal(validateNormalFile(new File(['x'],'x',{type})),kind);});
test('invalid files rejected before network',async()=>{for(const f of [null,new File([],'empty.png',{type:'image/png'}),new File(['x'],'x.html',{type:'text/html'}),new File(['x'],'voice.webm',{type:'audio/webm'}),new File([new Uint8Array(10*1024*1024+1)],'big.png',{type:'image/png'})])await assert.rejects(sendNormalMedia({...args,file:f,fetcher:()=>assert.fail('network')}));});
test('invalid recipient, session and caption rejected',async()=>{for(const x of [{authToken:''},{receiverId:a},{text:'x'.repeat(5001)}])await assert.rejects(sendNormalMedia({...args,...x,fetcher:()=>assert.fail('network')}));});
test('malformed or mismatched response never shown as success',async()=>{for(const x of [{receiver:a},{messageType:'audio'},{attachment:null},{isVoiceMessage:true},{text:'different'}])await assert.rejects(sendNormalMedia({...args,fetcher:async()=>response({...item,...x})}),/not confirmed/);});
test('optional blank caption is accepted with server label',async()=>assert.equal((await sendNormalMedia({...args,text:'',fetcher:async()=>response({...item,text:'Photo'})})).text,'Photo'));
test('HTTP errors never auto retry',async()=>{for(const status of [400,401,403,413,429,500]){let n=0;await assert.rejects(sendNormalMedia({...args,fetcher:async()=>{n++;return response(item,status);}}));assert.equal(n,1);}});
test('network failure not retried',async()=>{let n=0;await assert.rejects(sendNormalMedia({...args,fetcher:async()=>{n++;throw Error('network');}}));assert.equal(n,1);});
