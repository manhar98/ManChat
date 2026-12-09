import test from 'node:test';import assert from 'node:assert/strict';import {fetchStatistics} from '../src/security/adminStatistics.mjs';
const statistics={users:1,online:1,offline:0,blocked:0,groups:0,personalMessages:2,groupMessages:0,totalMessages:2,todayRegistrations:1,growth:Array.from({length:30},()=>({date:'2026-12-07',count:0})),asOf:'2026-12-07T12:00:00Z'};
const options=(body,status=200)=>({api:'http://localhost:5000',accountId:'a',storage:{getItem:()=> 'token'},fetcher:async(url,opts)=>{assert.equal(opts.cache,'no-store');assert.equal(opts.headers.Authorization,'Bearer token');return {ok:status===200,status,json:async()=>body};}});
test('valid aggregate response',async()=>assert.equal((await fetchStatistics(options({success:true,accountId:'a',statistics}))).totalMessages,2));
test('forbidden response',async()=>assert.rejects(fetchStatistics(options({},403)),/denied/));
test('wrong account',async()=>assert.rejects(fetchStatistics(options({success:true,accountId:'b',statistics})),/Session/));
test('invalid count',async()=>assert.rejects(fetchStatistics(options({success:true,accountId:'a',statistics:{...statistics,users:-1}})),/Invalid/));
test('missing token',async()=>assert.rejects(fetchStatistics({...options({}),storage:{getItem:()=>null}}),/sign in/));
