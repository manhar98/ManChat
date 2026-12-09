import {test} from 'node:test';import a from 'node:assert/strict';import {reportRequest} from '../src/security/adminReports.mjs';
const storage={getItem:()=> 'token'},accountId='a',api='http://localhost:5000';const ok={ok:true,json:async()=>({success:true,accountId})};
test('user report authenticated POST',async()=>{await reportRequest({api,accountId,storage,body:{kind:'user'},fetcher:async(u,o)=>{a.equal(u,api+'/api/reports');a.equal(o.method,'POST');a.equal(o.cache,'no-store');a.equal(o.headers.Authorization,'Bearer token');return ok;}});});
test('admin status update PATCH',async()=>{await reportRequest({api,accountId,storage,admin:true,path:'/abc',body:{status:'reviewed'},fetcher:async(u,o)=>{a.equal(u,api+'/api/admin/reports/abc');a.equal(o.method,'PATCH');return ok;}});});
test('denied access rejected',async()=>{await a.rejects(reportRequest({api,accountId,storage,admin:true,fetcher:async()=>({ok:false,status:403})}));});
test('wrong account rejected',async()=>{await a.rejects(reportRequest({api,accountId,storage,fetcher:async()=>({ok:true,json:async()=>({success:true,accountId:'b'})})}));});
