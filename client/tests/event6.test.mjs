import test from 'node:test';
import assert from 'node:assert/strict';
import {draftEvent,parseEvent,calendar} from '../src/utils/event6.mjs';
const input={title:'ગુજરાતી બેઠક',start:'2030-02-20T13:30',end:'2030-02-20T14:30',place:'A,B;C'};
const make=x=>draftEvent({...input,...x},0);
const id='a'.repeat(24);
test('local time round trip',()=>{
 const event=parseEvent(make());
 assert.equal(event.title,input.title);
 assert.equal(new Date(event.start).getHours(),13);
 assert.equal(Date.parse(event.end)-Date.parse(event.start),3600000);
});
test('past and reversed times',()=>{
 assert.throws(()=>draftEvent(input,Date.parse('2031-01-01')));
 assert.throws(()=>make({end:input.start}));
});
test('ordinary chat falls through',()=>{
 for(const v of ['hi','📅 hello','📊 Q | a | b',null,make().replace('02-20','02-31')])assert.equal(parseEvent(v),null);
});
test('no injected fields',()=>{
 for(const title of [' ','test|x','x\r\nATTENDEE:evil','a'.repeat(81)])assert.throws(()=>make({title}));
 assert.throws(()=>calendar(make(),'invalid'));
});
test('calendar folds Gujarati without splitting characters',()=>{
 const note='ગુજરાત '.repeat(20).trim();
 const data=calendar(make({note}),id);
 for(const line of data.split('\r\n'))assert.ok(Buffer.byteLength(line)<=75);
 assert.ok(data.replaceAll('\r\n ','').includes(note));
 assert.ok(data.includes('LOCATION:A\\,B\\;C'));
 assert.match(data,/DTSTART:\d{8}T\d{6}Z/);
});
