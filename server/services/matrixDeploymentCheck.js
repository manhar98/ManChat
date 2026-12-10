'use strict';
const {ownershipConfig} = require('./matrixAccountService');
const {checkProductionConfig} = require('./productionConfigCheck');
function checkMatrixDeployment(env=process.env) {
  const issues = [...checkProductionConfig(env)];
  // Never use local defaults in a production preflight, even on a dev machine.
  try { ownershipConfig({...env,NODE_ENV:'production'}); }
  catch { issues.push('Matrix production origin or server name invalid/missing'); }
  if (typeof env.MATRIX_ADMIN_TOKEN !== 'string' || !/^[!-~]{1,4096}$/.test(env.MATRIX_ADMIN_TOKEN)) {
    issues.push('Matrix admin credential invalid/missing');
  }
  return [...new Set(issues)];
}
module.exports={checkMatrixDeployment};
