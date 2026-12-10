'use strict';
const path=require('node:path');
require('dotenv').config({path:path.resolve(__dirname,'../.env'),quiet:true});
try {
  const issues=require('../services/matrixDeploymentCheck').checkMatrixDeployment();
  for (const issue of issues) console.log('CONFIG ISSUE: '+issue);
  console.log(issues.length?'MATRIX PRODUCTION CONFIG: BLOCKED':'MATRIX PRODUCTION CONFIG: STATIC CHECK PASS');
  console.log('HOSTED E2EE RELEASE: NOT VERIFIED (live tests required)');
  if (issues.length) process.exitCode=1;
} catch { console.error('MATRIX PRODUCTION CONFIG: CHECK FAILED'); process.exitCode=1; }
