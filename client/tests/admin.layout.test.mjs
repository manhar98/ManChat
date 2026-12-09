import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyAdmin} from '../src/security/adminAccess.mjs';
const good={success:true,role:'admin',accountId:'abc'};
function opts(status=200,data=good){return {accountId:'abc',api:'http://localhost:5000',storage:{getItem:()=> 'token'},fetcher:async(url,init)=>{assert.equal(url,'http://localhost:5000/api/admin/me');assert.equal(init.headers.Authorization,'Bearer token');assert.equal(init.cache,'no-store');return {status,ok:status===200,json:async()=>data};}};}
test('verified admin',async()=>assert.equal(await verifyAdmin(opts()),true));
test('normal user denied',async()=>assert.rejects(verifyAdmin(opts(403)),/denied/));
test('expired token',async()=>assert.rejects(verifyAdmin(opts(401)),/sign in/));
test('server failure',async()=>assert.rejects(verifyAdmin(opts(503)),/unavailable/));
test('fake role rejected',async()=>assert.rejects(verifyAdmin(opts(200,{...good,role:'user'})),/verified/));
test('wrong account rejected',async()=>assert.rejects(verifyAdmin(opts(200,{...good,accountId:'other'})),/verified/));
test('missing token rejected',async()=>assert.rejects(verifyAdmin({...opts(),storage:{getItem:()=>null}}),/sign in/));
test('changed session rejected',async()=>{let n=0;await assert.rejects(verifyAdmin({...opts(),storage:{getItem:()=>++n===1?'token':'other'}}),/verified/);});
test('aborted verification rejected',async()=>{const c=new AbortController();c.abort();await assert.rejects(verifyAdmin({...opts(),signal:c.signal}),/verified/);});
