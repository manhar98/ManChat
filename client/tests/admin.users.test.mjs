import test from 'node:test';import assert from 'node:assert/strict';import {adminUsersRequest} from '../src/security/adminUsers.mjs';
const base={api:'http://localhost:5000',accountId:'a',storage:{getItem:()=> 'token'}};
test('authenticated no-store request',async()=>{const data=await adminUsersRequest({...base,path:'?page=1',fetcher:async(url,o)=>{assert.equal(url,'http://localhost:5000/api/admin/users?page=1');assert.equal(o.cache,'no-store');assert.equal(o.headers.Authorization,'Bearer token');return {ok:true,json:async()=>({success:true,accountId:'a',users:[]})}}});assert.deepEqual(data.users,[]);});
test('block request',async()=>{await adminUsersRequest({...base,path:'/id/block',method:'PATCH',body:{blocked:true},fetcher:async(url,o)=>{assert.equal(o.method,'PATCH');assert.equal(o.body,'{"blocked":true}');return {ok:true,json:async()=>({success:true,accountId:'a'})}}});});
test('forbidden',async()=>assert.rejects(adminUsersRequest({...base,fetcher:async()=>({ok:false,status:403})}),/Access denied/));
test('wrong session',async()=>assert.rejects(adminUsersRequest({...base,fetcher:async()=>({ok:true,json:async()=>({success:true,accountId:'b'})})}),/Session changed/));
