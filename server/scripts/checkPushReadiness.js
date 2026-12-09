'use strict';
const mongoose=require('mongoose');
require('dotenv').config();
const {readConfig}=require('../services/webPushService');
async function main(){
  const apply=process.argv.includes('--apply');
  readConfig(process.env);
  console.log('VAPID key pair: OK');
  if(!process.env.MONGO_URI) throw new Error('Missing MONGO_URI');
  await mongoose.connect(process.env.MONGO_URI,{autoIndex:false,autoCreate:false,serverSelectionTimeoutMS:10000});
  for(const name of ['Notification','PushSubscription','NotificationPreference']){
    const Model=require('../models/'+name);
    if(apply) await Model.createIndexes();
    const indexes=await Model.listIndexes();
    for(const [keys,opts] of Model.schema.indexes()){
      const found=indexes.some(i=>JSON.stringify(i.key)===JSON.stringify(keys)&&(!opts.unique||i.unique===true)&&(opts.expireAfterSeconds===undefined||i.expireAfterSeconds===opts.expireAfterSeconds));
      if(!found){console.log(name+': missing required index '+JSON.stringify(keys));process.exitCode=1;}
    }
    console.log(name+': index check complete');
  }
  if(!process.exitCode) console.log('Push database readiness: PASS');
}
main().catch(()=>{console.error('Readiness check failed. Verify MongoDB, VAPID configuration and index conflicts. No secrets printed.');process.exitCode=1;}).finally(()=>mongoose.disconnect());
