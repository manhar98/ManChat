'use strict';
const path = require('node:path');
require('dotenv').config({path:path.resolve(__dirname,'../.env'), quiet:true});
const {loadConfig} = require('../config/productionConfig');
try {
  const c = loadConfig({...process.env,NODE_ENV:'production'});
  console.log('PRODUCTION CONFIG: READY (format checks only; no network requests)');
  console.log('TRUST PROXY:', c.trustProxy === false ? 'disabled' : c.trustProxy + ' explicit hops (verify ingress before live traffic)');
} catch (e) { console.error(e.message); process.exitCode=1; }
