import test from 'node:test';
import assert from 'node:assert/strict';
import { matrixRecoveryAllowed, matrixRecoveryRequest, matrixRecoveryFields, matrixRecoveryMessage } from '../src/utils/matrixRecovery.mjs';
const local = {dev:true,hostname:'localhost'};
const prod = {dev:false,hostname:'localhost'};
const valid = {enabled:true,confirmed:true,matrixPassword:'Matrix-test-only-123',password:'ManChat-test-123'};
test('loopback development pilot is allowed',()=>{
  for (const hostname of ['localhost','127.0.0.1','[::1]','::1']) assert.equal(matrixRecoveryAllowed({dev:true,hostname}),true);
});
test('production builds cannot enable recovery even on localhost',()=>{
  for (const hostname of ['localhost','127.0.0.1','chat.example']) assert.equal(matrixRecoveryAllowed({dev:false,hostname}),false);
});
test('LAN and remote dev servers cannot use destructive pilot',()=>{
  for (const hostname of ['192.168.1.2','chat.example','localhost.example','']) assert.equal(matrixRecoveryAllowed({dev:true,hostname}),false);
});
test('missing or nonboolean DEV fails closed',()=>{
  assert.equal(matrixRecoveryAllowed(),false);
  assert.equal(matrixRecoveryAllowed({dev:'true',hostname:'localhost'}),false);
});
test('production omits stale Matrix reset fields',()=>assert.deepEqual(matrixRecoveryRequest(prod,valid),{requested:false,fields:{}}));
test('normal development reset omits Matrix fields',()=>assert.deepEqual(matrixRecoveryRequest(local,{...valid,enabled:false}),{requested:false,fields:{}}));
test('explicit confirmed local reset retains legacy payload',()=>assert.deepEqual(matrixRecoveryRequest(local,valid),{requested:true,fields:{matrixAction:'reset',matrixPassword:valid.matrixPassword,matrixConfirmation:'REVOKE_MATRIX_DEVICES'}}));
test('local action requires explicit confirmation',()=>assert.throws(()=>matrixRecoveryRequest(local,{...valid,confirmed:false})));
test('local action requires a separate valid Matrix password',()=>{
  for (const matrixPassword of [valid.password,'short','x'.repeat(73),'123456789012\0']) assert.throws(()=>matrixRecoveryRequest(local,{...valid,matrixPassword}));
});
test('existing utility contract remains compatible',()=>assert.deepEqual(matrixRecoveryFields({enabled:false}),{}));
test('normal reset result does not imply Matrix recovery',()=>{
  for(const status of ['not_requested','not-requested']) assert.match(matrixRecoveryMessage(status,false),/Matrix password unchanged/);
});
test('unconfirmed reset does not claim Matrix recovery succeeded',()=>assert.match(matrixRecoveryMessage('unconfirmed',true),/unconfirmed/));
