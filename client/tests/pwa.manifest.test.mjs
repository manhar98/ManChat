import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root));
const manifest = JSON.parse(read('public/manifest.webmanifest'));
test('app identity and standalone scope', () => {
  assert.equal(manifest.name,'ManChat'); assert.equal(manifest.id,'/');
  assert.equal(manifest.start_url,'/'); assert.equal(manifest.scope,'/');
  assert.equal(manifest.display,'standalone');
});
test('required icon sizes and maskable icon', () => {
  for (const [size,purpose] of [['192x192','any'],['512x512','any'],['512x512','maskable']]) assert.ok(manifest.icons.some(i=>i.sizes===size && i.purpose===purpose));
});
test('manifest PNG files and actual dimensions', () => {
  for (const i of manifest.icons) {
    assert.match(i.src,/^\/icons\/[\w-]+\.png$/);
    const b=read('public'+i.src); const [w,h]=i.sizes.split('x').map(Number);
    assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(b.readUInt32BE(16),w); assert.equal(b.readUInt32BE(20),h);
  }
});
test('Apple icon dimensions',()=>{const b=read('public/icons/apple-touch-icon.png');assert.equal(b.readUInt32BE(16),180);assert.equal(b.readUInt32BE(20),180);});
test('HTML links and existing Vite entry',()=>{const html=read('index.html').toString();for(const s of ['href="/manifest.webmanifest"','href="/icons/apple-touch-icon.png"','href="/favicon.svg"','<title>ManChat</title>','src="/src/main.jsx"','id="root"'])assert.ok(html.includes(s));assert.equal((html.match(/rel="manifest"/g)||[]).length,1);});
