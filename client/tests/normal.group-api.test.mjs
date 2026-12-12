import test from 'node:test';
import assert from 'node:assert/strict';
import {groupActionRequest} from '../src/utils/normalGroupApi.mjs';
const g='a'.repeat(24),m='b'.repeat(24),base=`/api/groups/${g}`;
test('normal text uses explicit mode and correct group path',()=>assert.deepEqual(groupActionRequest(g,'send',{text:' hi '}),{path:`${base}/normal/messages`,method:'POST',body:{mode:'normal',text:'hi'}}));
test('reply reference is explicit and validated',()=>{assert.equal(groupActionRequest(g,'send',{text:'hi',replyTo:m}).body.replyTo,m);assert.throws(()=>groupActionRequest(g,'send',{text:'hi',replyTo:'bad'}));});
test('edit and reaction use only normal paths',()=>{assert.deepEqual(groupActionRequest(g,'edit',{text:'edit',messageId:m}),{path:`${base}/normal/messages/${m}/edit`,method:'PATCH',body:{mode:'normal',text:'edit'}});assert.equal(groupActionRequest(g,'reaction',{emoji:'❤️',messageId:m}).body.emoji,'❤️');});
test('existing authenticated delete paths are reused without body',()=>{for(const action of ['delete-for-me','delete-for-everyone'])assert.deepEqual(groupActionRequest(g,action,{messageId:m}),{path:`${base}/messages/${m}/${action}`,method:'PATCH'});});
test('invalid ids, text, emoji and actions rejected',()=>{assert.throws(()=>groupActionRequest('bad','send',{text:'hi'}));assert.throws(()=>groupActionRequest(g,'send',{text:' '}));assert.throws(()=>groupActionRequest(g,'send',{text:'x'.repeat(5001)}));assert.throws(()=>groupActionRequest(g,'reaction',{messageId:m,emoji:'🔥'}));assert.throws(()=>groupActionRequest(g,'delete-for-me',{messageId:'bad'}));assert.throws(()=>groupActionRequest(g,'unknown',{messageId:m}));});
