import test from 'node:test';import assert from 'node:assert/strict';import {previewType} from '../src/matrix/mediaPreview.mjs';
const bytes=s=>new TextEncoder().encode(s);
test('PNG and JPEG signatures',()=>{assert.equal(previewType(Uint8Array.of(137,80,78,71,13,10,26,10),'a.png.download'),'image/png');assert.equal(previewType(Uint8Array.of(255,216,255),'a.jpg.download'),'image/jpeg');});
test('passive image containers',()=>{assert.equal(previewType(bytes('GIF89a'),'a.gif'),'image/gif');assert.equal(previewType(bytes('RIFF0000WEBP'),'a.webp'),'image/webp');});
test('audio containers',()=>{assert.equal(previewType(bytes('RIFF0000WAVE'),'a.wav'),'audio/wav');assert.equal(previewType(bytes('OggS'),'a.ogg'),'audio/ogg');assert.equal(previewType(bytes('ID3'),'a.mp3'),'audio/mpeg');});
test('video and voice containers',()=>{const b=Uint8Array.of(26,69,223,163);assert.equal(previewType(b,'voice-message.webm.download'),'audio/webm');assert.equal(previewType(b,'clip.webm'),'video/webm');assert.equal(previewType(bytes('0000ftyp'),'clip.mp4'),'video/mp4');});
test('active formats and documents are download only',()=>{for(const n of ['a.svg','a.html','a.pdf','a.js'])assert.equal(previewType(bytes('<html>'),'a'+n),null);});
test('mismatched or empty file rejected',()=>{assert.equal(previewType(bytes('<svg>'),'a.png'),null);assert.equal(previewType(new Uint8Array(),'a.mp4'),null);});
