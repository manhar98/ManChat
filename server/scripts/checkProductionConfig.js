'use strict';
const path=require('node:path');
const fs=require('node:fs');
const dotenv=require('dotenv');
const {checkProductionConfig}=require('../services/productionConfigCheck');
const root=path.resolve(__dirname,'../..');
function parse(file){return fs.existsSync(file)?dotenv.parse(fs.readFileSync(file)):{};}
const server=parse(path.join(root,'server/.env'));
const client={...parse(path.join(root,'client/.env')),...parse(path.join(root,'client/.env.local')),...parse(path.join(root,'client/.env.production')),...parse(path.join(root,'client/.env.production.local'))};
const issues=checkProductionConfig({...server,...Object.fromEntries(Object.entries(client).filter(([k])=>k.startsWith('VITE_'))),...process.env});
if(issues.length){console.error('Production configuration checklist failed:\n'+issues.join('\n'));process.exitCode=1;}else console.log('Basic production configuration checklist passed; deployment audit still required.');
