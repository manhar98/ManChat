import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {destination} from '../src/utils/attachmentNavigation9.mjs';
import {attachmentFiles,plannedAttachments} from '../src/utils/advancedAttachmentOptions.mjs';
const menu=readFileSync(new URL('../src/components/AdvancedAttachmentMenu.jsx',import.meta.url),'utf8');
const all=Array(9).fill(true);
test('four native file actions and five custom actions in order',()=>{
 assert.deepEqual(attachmentFiles.map(x=>x.id),['document','media','camera','audio']);
 assert.deepEqual([...menu.matchAll(/<(\w+)Picker /g)].map(m=>m[1]),['Contact','Poll','Event','Sticker','Location']);
 assert.ok(menu.indexOf('attachmentFiles.map')>=0 && menu.indexOf('attachmentFiles.map')<menu.indexOf('<ContactPicker'));
 assert.equal(plannedAttachments.length,0);
 assert.ok(!menu.includes('Coming soon'));
});
test('native file handling and existing drafts preserved',()=>{
 assert.match(menu,/accept=\{option.accept\}/);
 assert.match(menu,/capture=\{option.capture\} onChange=\{onChoose\}/);
 assert.equal(menu.match(/blocked=\{contactBlocked\}/g)?.length,5);
 assert.equal(menu.match(/onDraft=\{onContactDraft\}/g)?.length,4);
 assert.match(menu,/<StickerPicker blocked=\{contactBlocked\} onChoose=\{onChoose\}/);
});
test('dialogs keep their keyboard controls',()=>{
 assert.ok(menu.includes('dialog[open]')&&menu.includes('event.target.closest("dialog")'));
});
test('desktop and mobile arrow movement',()=>{
 assert.equal(destination('ArrowDown',0,all,1),1);
 assert.equal(destination('ArrowDown',0,all,3),3);
 assert.equal(destination('ArrowUp',8,all,3),5);
 assert.equal(destination('ArrowRight',2,all,3,true),1);
});
test('disabled actions and boundaries',()=>{
 const partial=all.map((_,i)=>i<4);
 assert.equal(destination('End',0,partial,3),3);
 assert.equal(destination('ArrowDown',1,partial,3),-1);
 assert.equal(destination('Home',3,partial,1),0);
 assert.equal(destination('ArrowLeft',0,partial,1),-1);
 for(const key of ['Tab','Enter','Escape',' '])assert.equal(destination(key,1,all,3),-1);
});
