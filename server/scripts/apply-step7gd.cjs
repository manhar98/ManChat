'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {randomBytes} = require('node:crypto');
const specs = {
 'server/services/matrixRoomService.js': [
  ["const {createHash}=require('node:crypto');", "const {createHash}=require('node:crypto');\nconst {localRoom}=require('./matrixRoomIdentity');"],
  [String.raw`function validRoomId(id){return typeof id==='string'&&/^![A-Za-z0-9_-]{1,200}:manchat\.test$/.test(id);}`, "function validRoomId(id,env=process.env){return localRoom(id,env);}"],
  ["if(!validRoomId(id))throw Error('Invalid room ID');", "if(!validRoomId(id,env))throw Error('Invalid room ID');"]],
 'server/services/matrixGroupRotation.js': [
  ["const {createHash}=require('node:crypto');", "const {createHash}=require('node:crypto');\nconst {localUser}=require('./matrixRoomIdentity');"],
  ["if(!validRoomId(id))throw Error('Invalid local room');", "if(!validRoomId(id,env))throw Error('Invalid local room');"],
  [String.raw`!/^@[^:\s]+:manchat\.test$/.test(e.state_key)`, "!localUser(e.state_key)"]],
 'client/src/matrix/productionCrypto.mjs': [
  ["export const BASE='http://127.0.0.1:8008';", "import {LOCAL_MATRIX_ORIGIN,LOCAL_SERVER_NAME,isMatrixUser} from './matrixEndpoint.mjs';\nexport const BASE=LOCAL_MATRIX_ORIGIN;\nexport const SERVER_NAME=LOCAL_SERVER_NAME;"],
  [String.raw`typeof link!=='string'||!/^@[^:\s]+:manchat\.test$/.test(link)`, "!isMatrixUser(link,SERVER_NAME)"],
  [String.raw`!/^@[^:\s]+:manchat\.test$/.test(user)`, "!isMatrixUser(user,SERVER_NAME)"]],
 'client/src/matrix/actualMedia.mjs': [
  ["import {BASE} from './productionCrypto.mjs';", "import {BASE,SERVER_NAME} from './productionCrypto.mjs';\nimport {mediaId,mediaDownloadUrl} from './matrixEndpoint.mjs';"],
  [String.raw`export function localMxc(uri){const match=typeof uri==='string'&&/^mxc:\/\/manchat\.test\/([A-Za-z0-9_-]{1,255})$/.exec(uri);if(!match)throw Error('Invalid local media URI');return match[1];}`, "export function localMxc(uri){return mediaId(uri,SERVER_NAME);}"],
  ['`${BASE}/_matrix/client/v1/media/download/manchat.test/${localMxc(row.file.url)}`', 'mediaDownloadUrl(BASE,SERVER_NAME,row.file.url,{allowLocalHttp:true})']],
 'client/src/matrix/actualGroup.mjs': [
  ["import {BASE} from './productionCrypto.mjs';", "import {BASE,SERVER_NAME} from './productionCrypto.mjs';\nimport {isMatrixUser,isMatrixRoom,mediaDownloadUrl} from './matrixEndpoint.mjs';"],
  [String.raw`const localUser=u=>typeof u==='string'&&/^@[^:\s]+:manchat\.test$/.test(u);`, "const localUser=u=>isMatrixUser(u,SERVER_NAME);"],
  [String.raw`!/^![^:\s]+:manchat\.test$/.test(id)`, "!isMatrixRoom(id,SERVER_NAME)"],
  ['`${BASE}/_matrix/client/v1/media/download/manchat.test/${localMxc(row.file.url)}`', 'mediaDownloadUrl(BASE,SERVER_NAME,row.file.url,{allowLocalHttp:true})']],
 'client/src/matrix/cryptoClient.js': [
  ['import { createClient } from "matrix-js-sdk";', 'import { createClient } from "matrix-js-sdk";\nimport { localCryptoPilotAllowed } from "./matrixEndpoint.mjs";\nconst pilotAllowed = () => localCryptoPilotAllowed({dev: import.meta.env.DEV, hostname: location.hostname, secure: window.isSecureContext});'],
  ['secure: () =>\n    window.isSecureContext &&\n    ["localhost", "127.0.0.1"].includes(\n      location.hostname\n    ),', 'secure: pilotAllowed,'],
  ['async function close() {\n  automaticPaused = true;', 'async function close() {\n  automaticPaused = true;\n  // Outside the pilot do not contact localhost or delete saved keys.\n  if (!pilotAllowed()) return;']],
 'client/src/components/MatrixCryptoSettings.jsx': [
  ["import MatrixRecoveryPanel from './MatrixRecoveryPanel.jsx';", "import MatrixRecoveryPanel from './MatrixRecoveryPanel.jsx';\nimport {localCryptoPilotAllowed} from '../matrix/matrixEndpoint.mjs';"],
  [' async function run(fn){setBusy(true);', ' const pilotAllowed=localCryptoPilotAllowed({dev:import.meta.env.DEV,hostname:location.hostname,secure:window.isSecureContext});\n async function run(fn){if(!pilotAllowed)return;setBusy(true);'],
  [' return <section><h3>Matrix crypto device (local testing)</h3>', ' if(!pilotAllowed)return <section><h3>Matrix crypto device</h3><p>Hosted encrypted chat is not enabled yet. Existing encryption keys are preserved.</p></section>;\n return <section><h3>Matrix crypto device (local testing)</h3>']]
};
function patch(source, pairs) {
  const newline=source.includes('\r\n')?'\r\n':'\n';
  let s=source.replace(/\r\n/g,'\n');
  for(const [a,b] of pairs){
    const count=(v)=>s.split(v).length-1;
    if(count(b)===1)continue;
    if(count(a)!==1 || count(b)!==0)throw Error('Unknown or duplicate source anchor');
    s=s.replace(a,()=>b);
  }
  return s.replace(/\n/g,newline);
}
function apply(root){
  for(const f of ['server/services/matrixRoomIdentity.js','client/src/matrix/matrixEndpoint.mjs'])if(!fs.existsSync(path.join(root,f)))throw Error('Helper missing');
  const plan=Object.entries(specs).map(([f,pairs])=>{
    const file=path.join(root,f),old=fs.readFileSync(file,'utf8'),next=patch(old,pairs),backup=file+'.step7gd.bak';
    if(old!==next&&fs.existsSync(backup))throw Error('Backup exists');
    return {file,old,next,backup};
  }).filter(p=>p.old!==p.next);
  const staged=[],changed=[];
  try{
    for(const p of plan){fs.writeFileSync(p.backup,p.old,{flag:'wx'});const temp=p.file+'.'+randomBytes(6).toString('hex')+'.tmp';staged.push({...p,temp});fs.writeFileSync(temp,p.next,{flag:'wx'});}
    for(const p of staged){if(fs.readFileSync(p.file,'utf8')!==p.old)throw Error('Source changed');fs.renameSync(p.temp,p.file);changed.push(p);}
  }catch(e){for(const p of changed.reverse())if(fs.readFileSync(p.file,'utf8')===p.next)fs.writeFileSync(p.file,p.old);throw e;}
  finally{for(const p of staged)if(fs.existsSync(p.temp))fs.unlinkSync(p.temp);}
  return plan.length;
}
if(require.main===module){try{const n=apply(path.resolve(__dirname,'../..'));console.log(n?`STEP 7GD PATCH: APPLIED (${n} files; backups created)`:'STEP 7GD PATCH: ALREADY APPLIED');}catch{console.error('STEP 7GD PATCH FAILED: check helper files, original anchors and backups');process.exitCode=1;}}
module.exports={specs,patch,apply};
