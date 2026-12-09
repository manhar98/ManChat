const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const {createRequireAdmin} = require('../middleware/requireAdmin');
const actor='a'.repeat(24), target='b'.repeat(24);
function loadRoutes(grant, auditOk=true) {
 const handlers=[], middleware=[], calls=[];
 const router={use(...f){middleware.push(...f)},get(p,f){handlers.push(['GET',p,f])},post(p,f){handlers.push(['POST',p,f])},patch(p,f){handlers.push(['PATCH',p,f])}};
 const protect=(req,res,next)=>req.user?next():res.status(401).json({success:false});
 const mock={express:{Router:()=>router},'../middleware/authMiddleware':protect,'../middleware/requireAdmin':{createRequireAdmin},'../models/AdminGrant':{exists:async()=>grant.value},'../models/AdminAuditEvent':{create:async e=>{calls.push(e);if(!auditOk)throw Error('audit failure')}},'../services/adminAudit':require('../services/adminAudit'),'../services/adminUsers':{changeBlock:async()=>{calls.push('block');return 200},parseQuery(){},listUsers:async()=>({users:[]})},'../services/adminGroups':{deactivateGroup:async()=>{calls.push('group');return 200},parseQuery(){},listGroups:async()=>({groups:[]})},'../services/adminReports':{...require('../services/adminReports'),update:async()=>{calls.push('report');return {_id:target}}},'../services/adminStatistics':{getStatistics:async()=>({users:1})}};
 const module={exports:{}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../routes/adminRoutes.js'),'utf8'),{module,require:n=>{if(Object.hasOwn(mock,n))return mock[n];if(n.startsWith('../models/'))return {};throw Error('Unexpected dependency '+n)},console:{error(){}}});
 async function request(method,p,user,body={}){const h=handlers.find(x=>x[0]===method&&x[1]===p);assert.ok(h);let status=200,data,headers={};const res={set(k,v){headers[k]=v;return this},status(n){status=n;return this},json(v){data=v;return this}};const req={user,body,query:{},params:{id:target},app:{get:()=>({})}};const stack=[...middleware,h[2]];async function run(i){if(i<stack.length){let downstream;await stack[i](req,res,()=>{downstream=run(i+1);return downstream});await downstream;}}await run(0);return {status,data,headers};}
 return {handlers,request,calls};
}
const admin={_id:actor,isBlocked:false,isPhoneVerified:true};
test('all ten admin endpoints reject missing authentication',async()=>{const r=loadRoutes({value:true});assert.equal(r.handlers.length,10);for(const [m,p] of r.handlers)assert.equal((await r.request(m,p,null)).status,401);assert.equal(r.calls.length,0)});
test('all endpoints reject ordinary users despite forged role',async()=>{const r=loadRoutes({value:false});for(const [m,p] of r.handlers)assert.equal((await r.request(m,p,{...admin,role:'admin'},{role:'admin'})).status,403);assert.equal(r.calls.length,0)});
test('blocked and unverified administrators denied everywhere',async()=>{const r=loadRoutes({value:true});for(const [m,p] of r.handlers)for(const u of [{...admin,isBlocked:true},{...admin,isPhoneVerified:false}])assert.equal((await r.request(m,p,u)).status,403)});
test('revocation checked on next request',async()=>{const grant={value:true},r=loadRoutes(grant);assert.equal((await r.request('GET','/me',admin)).status,200);grant.value=false;assert.equal((await r.request('GET','/me',admin)).status,403)});
test('moderation routes record actor and target from server context',async()=>{const r=loadRoutes({value:true});for(const [p,body,action] of [['/users/:id/block',{blocked:true},'user.block'],['/groups/:id/deactivate',{confirm:true},'group.deactivate'],['/reports/:id',{status:'resolved'},'report.resolved']]){const v=await r.request('PATCH',p,admin,{...body,actor:target});assert.equal(v.status,200);assert.equal(v.data.auditRecorded,true);assert.deepEqual(r.calls.at(-1),{actor,target,action});assert.equal(v.headers['Cache-Control'],'no-store')}});
test('audit failure is surfaced even after mutation',async()=>{const r=loadRoutes({value:true},false);const v=await r.request('PATCH','/users/:id/block',admin,{blocked:true});assert.equal(v.status,503);assert.equal(v.data.auditRecorded,false);assert.equal(r.calls[0],'block')});
