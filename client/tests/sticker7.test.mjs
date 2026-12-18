import test from 'node:test';
import assert from 'node:assert/strict';
import {crop,checkPhoto,stickerFile} from '../src/utils/sticker7.mjs';
test('center landscape and portrait',()=>{
 assert.deepEqual(crop(800,600),[100,0,600,600]);
 assert.deepEqual(crop(600,800),[0,100,600,600]);
});
test('zoom and pan stay within source',()=>{
 assert.deepEqual(crop(900,600,3,100,100),[700,400,200,200]);
 assert.deepEqual(crop(900,600,3,0,0),[0,0,200,200]);
 for(const z of [NaN,0,4])assert.throws(()=>crop(10,10,z));
});
test('photo input limits',()=>{
 for(const type of ['image/png','image/webp','image/jpeg'])checkPhoto({type,size:10485760});
 for(const size of [0,10485761])assert.throws(()=>checkPhoto({type:'image/png',size}));
 assert.throws(()=>checkPhoto({type:'image/svg+xml',size:100}));
});
test('PNG export and failure',async()=>{
 const mock=blob=>({toBlob:cb=>cb(blob)});
 const file=await stickerFile(mock(new Blob(['png'],{type:'image/png'})));
 assert.equal(file.name,'ManChat-sticker.png');
 assert.equal(file.type,'image/png');
 await assert.rejects(stickerFile(mock(null)));
});
test('canvas shape, crop and Gujarati text commands',async()=>{
 const {drawSticker}=await import('../src/utils/sticker7.mjs');
 for(const round of [true,false]){
  const calls=[];
  const ctx=new Proxy({},{get:(_,name)=>(...args)=>calls.push([name,...args])});
  drawSticker({getContext:()=>ctx},{width:800,height:600},{zoom:2,x:50,y:50,round,label:'મજા'});
  assert.ok(calls.some(c=>c[0]===(round?'arc':'roundRect')));
  assert.deepEqual(calls.find(c=>c[0]==='drawImage').slice(2,6),[250,150,300,300]);
  assert.equal(calls.find(c=>c[0]==='fillText')[1],'મજા');
  assert.equal(calls.at(-1)[0],'restore');
 }
});
