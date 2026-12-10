'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {randomBytes} = require('node:crypto');
const files = ['matrixGroupRotation.js', 'matrixRoomService.js'];
const before = "new URL(env.MATRIX_BASE_URL||'http://127.0.0.1:8008')";
const after = "new URL(require('./matrixAccountService').ownershipConfig(env).origin)";
function patch(source) {
  const count = (s) => source.split(s).length - 1;
  if (count(after) === 1 && count(before) === 0) return source;
  if (count(before) !== 1 || count(after) !== 0) throw Error('Unexpected Matrix service source');
  return source.replace(before, after);
}
function apply(root) {
  const owner = require(path.join(root,'services','matrixAccountService.js'));
  if (typeof owner.ownershipConfig !== 'function') throw Error('Part 2B ownershipConfig missing');
  const plan = files.map(name => {
    const target = path.join(root,'services',name);
    const original = fs.readFileSync(target,'utf8');
    const next = patch(original);
    const backup = target + '.step7gc.bak';
    if (next !== original && fs.existsSync(backup)) throw Error('Existing backup; inspect before retry');
    return {target, original, next, backup};
  }).filter(x => x.original !== x.next);
  if (!plan.length) return false;
  // Verify both source anchors before writing; never overwrite a backup.
  const staged = [];
  const changed = [];
  try {
    for (const p of plan) {
      fs.writeFileSync(p.backup,p.original,{flag:'wx'});
      const temp = p.target + '.step7gc-' + randomBytes(6).toString('hex') + '.tmp';
      staged.push({...p,temp});
      fs.writeFileSync(temp,p.next,{flag:'wx'});
    }
    for (const p of staged) {
      if (fs.readFileSync(p.target,'utf8') !== p.original) throw Error('Source changed during patch');
      fs.renameSync(p.temp,p.target);
      changed.push(p);
    }
    return true;
  } catch (error) {
    for (const p of changed.reverse()) {
      if (fs.readFileSync(p.target,'utf8') === p.next) fs.writeFileSync(p.target,p.original);
    }
    throw error;
  } finally {
    for (const p of staged) if (fs.existsSync(p.temp)) fs.unlinkSync(p.temp);
  }
}
if (require.main === module) {
  try { console.log(apply(path.resolve(__dirname,'..')) ? 'STEP 7GC PATCH: APPLIED (backups created)' : 'STEP 7GC PATCH: ALREADY APPLIED'); }
  catch { console.error('STEP 7GC PATCH FAILED: check service anchors, Part 2B module and backups'); process.exitCode=1; }
}
module.exports={patch,apply};
