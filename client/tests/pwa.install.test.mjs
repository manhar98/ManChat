import test from 'node:test';
import assert from 'node:assert/strict';
import {createInstallStore} from '../src/utils/pwaInstall.mjs';
function setup(standalone=false){const w=new EventTarget();w.navigator={standalone};w.isSecureContext=true;w.matchMedia=()=>({matches:false});return [w,createInstallStore(w)];}
function offer(w,outcome='accepted'){const e=new Event('beforeinstallprompt',{cancelable:true});e.prompt=async()=>{};e.userChoice=Promise.resolve({outcome});w.dispatchEvent(e);return e;}
test('initial unavailable',async()=>{const [,s]=setup();assert.equal(await s.install(),'unavailable');});
test('capture and accept',async()=>{const [w,s]=setup();assert.equal(offer(w).defaultPrevented,true);assert.equal(s.getSnapshot().available,true);assert.equal(await s.install(),'accepted');assert.equal(s.getSnapshot().available,false);});
test('dismiss consumes prompt',async()=>{const [w,s]=setup();offer(w,'dismissed');assert.equal(await s.install(),'dismissed');assert.equal(await s.install(),'unavailable');});
test('standalone detected',()=>{const [,s]=setup(true);assert.equal(s.getSnapshot().installed,true);});
test('appinstalled clears prompt',()=>{const [w,s]=setup();offer(w);w.dispatchEvent(new Event('appinstalled'));assert.equal(s.getSnapshot().installed,true);assert.equal(s.getSnapshot().available,false);});
test('subscribers notified and removable',()=>{const [w,s]=setup();let n=0;const stop=s.subscribe(()=>n++);offer(w);stop();offer(w);assert.equal(n,1);});
test('rejected prompt clears busy',async()=>{const [w,s]=setup();const e=offer(w);e.prompt=async()=>{throw Error('fail');};await assert.rejects(s.install());assert.equal(s.getSnapshot().busy,false);});
