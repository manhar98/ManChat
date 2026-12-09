'use strict';
const {manageIndexes}=require('../services/databaseIndexes');
async function main(){
 const args=process.argv.slice(2);
 if(args.length>1 || (args.length===1&&!['--plan','--apply'].includes(args[0]))) throw new Error('Usage: --plan or --apply');
 require('dotenv').config({path:require('node:path').join(__dirname,'../.env'),quiet:true});
 const mongoose=require('mongoose');
 try{
  const uri=process.env.MONGO_URI;
  if(!uri) throw new Error('Missing MONGO_URI');
  await mongoose.connect(uri,{autoIndex:false,autoCreate:false,serverSelectionTimeoutMS:10000});
  console.log('Database:',mongoose.connection.db.databaseName);
  console.table(await manageIndexes(mongoose.connection.db,{apply:args[0]==='--apply'}));
 }finally{await mongoose.disconnect();}
}
main().catch(()=>{console.error('Index operation failed. Check database connection and permissions. Some earlier indexes may have been created; rerun --plan.');process.exitCode=1;});
