'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '../..');
const REQUIRED = {
  server: ['matrix.account','matrix.hardening','matrix.provision','matrix.session-revocation','matrix.room-mapping','matrix.group-rotation','matrix.legacy-readonly','matrix.notification-privacy','matrix.production-config','matrix.push-gateway','matrix.release-gate','security.api','security.database','security.final','security.monitoring','security.session','security.socket','security.upload'].map(x=>x+'.test.js'),
  client: [...['matrix.actual-compatibility','matrix.actual-features','matrix.actual-final','matrix.actual-group','matrix.actual-history','matrix.actual-media','matrix.actual-personal','matrix.actual-recovery','matrix.chat-extras','matrix.cross-signing','matrix.hardening-device','matrix.history-scheduler','matrix.media-preview','matrix.production','push.worker'].map(x=>x+'.test.mjs'),'pwa.push.integration.test.cjs','security.performance.test.cjs']
};
const MANUAL = [
 'Verify live authentication, OTP, revocation, blocked users and direct API/socket authorization.',
 'Verify Matrix device trust, identity changes, ciphertext-only new messages and no plaintext fallback.',
 'Verify removed group members cannot receive new keys/messages; test concurrent membership changes.',
 'Verify recovery on a fresh device without deleting existing keys; test backup completeness.',
 'Verify HTTPS, CORS, CSP, reverse proxy, firewall, secret handling and actual database permissions.',
 'Verify background push, per-device binding, revocation and multi-user isolation.',
 'Review legacy plaintext retention, metadata exposure, call security and production load.',
 'Resolve pilot-only limitations; obtain independent security review and documented release approval.'
];
function execute(kind,args,cwd){
 const opts={cwd,encoding:'utf8',stdio:'pipe',timeout:180000,maxBuffer:8*1024*1024,windowsHide:true};
 // Windows npm is a batch wrapper. Only fixed, internal npm arguments reach cmd.exe.
 const result=kind==='node'?spawnSync(process.execPath,args,opts):process.platform==='win32'?spawnSync('cmd.exe',['/d','/c','npm',...args],opts):spawnSync('npm',args,opts);
 return !result.error && result.status===0;
}
function evaluate({root=ROOT,mode='pilot',exists=fs.existsSync,run=execute}={}){
 if(!['pilot','production'].includes(mode))throw Error('Use pilot or production');
 const checks=[];
 const add=(name,status)=>checks.push({name,status});
 const attempt=(name,kind,args,cwd)=>{try{add(name,run(kind,args,cwd)===true?'PASS':'FAIL');}catch{add(name,'FAIL');}};
 for(const side of Object.keys(REQUIRED)){
  const cwd=path.join(root,side);
  for(const name of REQUIRED[side]){
   const relative=path.join('tests',name);
   if(!exists(path.join(cwd,relative)))add(side+'/'+relative,'MISSING');
   else attempt(side+'/'+relative,'node',['--test',relative],cwd);
  }
 }
 if(exists(path.join(root,'client/package.json')))attempt('Client build','npm',['run','build'],path.join(root,'client'));else add('Client build','MISSING');
 for(const side of ['server','client']){
  const cwd=path.join(root,side);
  if(!exists(path.join(cwd,'package-lock.json')))add(side+' dependency audit','MISSING');
  else attempt(side+' dependency audit','npm',['audit','--audit-level=high'],cwd);
 }
 if(mode==='production'){
  const script=path.join(root,'server/scripts/checkProductionConfig.js');
  if(exists(script))attempt('Basic production configuration','node',[script],root);else add('Basic production configuration','MISSING');
 }else add('Basic production configuration','SKIPPED');
 const automatedPassed=checks.every(x=>x.status==='PASS'||(mode==='pilot'&&x.status==='SKIPPED'));
 return {mode,checks,automatedPassed,releaseApproved:false,manualPending:[...MANUAL]};
}
if(require.main===module){
 try{
  const report=evaluate({mode:process.argv[2]||'pilot'});
  for(const c of report.checks)console.log(`${c.status.padEnd(8)} ${c.name}`);
  console.log(`\nAutomated checks: ${report.automatedPassed?'PASS':'FAIL'}`);
  console.log('Production release: BLOCKED (manual verification required)');
  for(const item of report.manualPending)console.log('- '+item);
  process.exitCode=report.automatedPassed&&report.mode==='pilot'?0:1;
 }catch{console.error('Release gate could not run. Use pilot or production.');process.exitCode=1;}
}
module.exports={evaluate,REQUIRED};
