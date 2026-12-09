import test from 'node:test';
import assert from 'node:assert/strict';
import {trusted} from '../src/matrix/actualPersonal.mjs';
const p={own:'@alice:manchat.test',peer:'@bob:manchat.test'};
function mock({changed=false,blocked=false,unsigned=false,approval=false,empty=false,offline=false,keyChange=false}={}){
 let n=0;
 const crypto={getUserVerificationStatus:async()=>({isVerified:()=>true,needsUserApproval:approval}),getUserDeviceInfo:async([u])=>{n++;return new Map([[u,new Map(empty?[]:[[changed&&n>2?'new':'D',{getFingerprint:()=>keyChange&&n>2?'changed':'key'}]])]])},getDeviceVerificationStatus:async()=>({isVerified:()=>true,signedByOwner:!unsigned,blocked})};
 return {getCrypto:()=>crypto,getUserId:()=>p.own,getSyncState:()=>offline?'ERROR':'SYNCING'};
}
test('stable verified devices pass',async()=>trusted(mock(),p));
for(const [name,opts,pattern] of [['changed devices',{changed:true},/Device list/],['changed fingerprint',{keyChange:true},/Device list/],['blocked device',{blocked:true},/cross-signed/],['unsigned device',{unsigned:true},/cross-signed/],['identity approval',{approval:true},/cross-signing/],['missing devices',{empty:true},/No known/],['offline',{offline:true},/session unavailable/]])test(name,async()=>assert.rejects(trusted(mock(opts),p),pattern));
