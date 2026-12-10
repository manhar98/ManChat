'use strict';
const fs = require('node:fs');
const path = require('node:path');
function replaceOne(source, from, to) {
  if (source.split(from).length !== 2) throw Error('Unexpected source anchor');
  return source.replace(from, () => to);
}
function patchAdmin(source) {
  const nl = source.includes('\r\n') ? '\r\n' : '\n';
  let s = source.replace(/\r\n/g, '\n');
  if (s.includes('// STEP_7G_ADMIN_POLICY')) return source;
  s = replaceOne(s, " const base=new URL(env.MATRIX_BASE_URL||'http://127.0.0.1:8008');", ` // STEP_7G_ADMIN_POLICY
 const production=env.NODE_ENV==='production';
 if(production && (!env.MATRIX_BASE_URL || !env.MATRIX_SERVER_NAME))throw Error('Matrix production configuration missing');
 let base;
 try{base=new URL(env.MATRIX_BASE_URL||'http://127.0.0.1:8008');}catch{throw Error('Unsafe Matrix base URL');}
 if(production && (base.protocol!=='https:' || ![base.origin,base.origin+'/'].includes(env.MATRIX_BASE_URL)))throw Error('Unsafe Matrix production origin');`);
  s = replaceOne(s, " const server=env.MATRIX_SERVER_NAME||'manchat.test', token=env.MATRIX_ADMIN_TOKEN;", ` const server=env.MATRIX_SERVER_NAME||'manchat.test', token=env.MATRIX_ADMIN_TOKEN;
 if(production && !/^[a-zA-Z0-9.-]+(?::[0-9]+)?$/.test(server))throw Error('Invalid Matrix server name');`);
  return s.replace(/\n/g,nl);
}
function patchSession(source) {
  const nl = source.includes('\r\n') ? '\r\n' : '\n';
  let s = source.replace(/\r\n/g, '\n');
  if (s.includes('// STEP_7G_SESSION_POLICY')) return source;
  s = replaceOne(s, 'function options(body={},reset=false){', 'function options(body={},reset=false,env=process.env){');
  s = replaceOne(s, ' if(body.matrixAction===undefined&&body.matrixPassword===undefined&&body.matrixConfirmation===undefined)return null;', ` if(body.matrixAction===undefined&&body.matrixPassword===undefined&&body.matrixConfirmation===undefined)return null;
 // STEP_7G_SESSION_POLICY
 // ManChat credentials alone cannot authorize destructive Matrix recovery in production.
 if(env.NODE_ENV==='production')throw Error('Self-service Matrix recovery unavailable');`);
  s = replaceOne(s, 'async function applyMatrixAction(account,option,{Mapping,adminFactory}={}){\n if(!option)return \'not_requested\';', `async function applyMatrixAction(account,option,{Mapping,adminFactory,env=process.env}={}){
 if(!option)return 'not_requested';
 if(env.NODE_ENV==='production')return 'unconfirmed';`);
  return s.replace(/\n/g,nl);
}
function apply(root) {
  const files = [['services/matrixAdminService.js',patchAdmin],['services/matrixSessionService.js',patchSession]].map(([name,patch])=>{
    const file=path.join(root,name), old=fs.readFileSync(file,'utf8');
    return {file,old,next:patch(old),backup:file+'.step7g.bak'};
  });
  if(files.every(f=>f.old===f.next))return 'ALREADY APPLIED';
  if(files.some(f=>f.old===f.next||fs.existsSync(f.backup)))throw Error('Partial patch or existing backup');
  for(const f of files)fs.writeFileSync(f.backup,f.old,{flag:'wx'});
  try{for(const f of files)fs.writeFileSync(f.file,f.next);}catch(e){for(const f of files)fs.writeFileSync(f.file,f.old);throw e;}
  return 'APPLIED (2 backups created)';
}
if(require.main===module){try{console.log('STEP 7G PATCH: '+apply(path.resolve(__dirname,'..')));}catch{console.error('STEP 7G PATCH FAILED: check service anchors and existing backups; do not overwrite');process.exitCode=1;}}
module.exports={patchAdmin,patchSession,apply};
