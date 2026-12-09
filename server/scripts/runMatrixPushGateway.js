'use strict';
require('dotenv').config({path:require('node:path').join(__dirname,'../.env')});
const express=require('express');
const mongoose=require('mongoose');
const User=require('../models/User');
const Mapping=require('../models/MatrixAccount');
const {createWebPushService}=require('../services/webPushService');
const {makeGateway}=require('../services/matrixPushGateway');
async function main(){
 const e=process.env, account=e.MATRIX_PUSH_PILOT_ACCOUNT, matrix=e.MATRIX_PUSH_PILOT_MATRIX_ID, sv=Number(e.MATRIX_PUSH_PILOT_SESSION_VERSION);
 if(!/^[a-f0-9]{24}$/i.test(account||'')||!/^@[a-z0-9._=/-]+:[a-zA-Z0-9.:-]+$/.test(matrix||'')||matrix.split(':').slice(1).join(':')!==(e.MATRIX_SERVER_NAME||'manchat.test')||!/^\d+$/.test(e.MATRIX_PUSH_PILOT_SESSION_VERSION||'')||!Number.isSafeInteger(sv))throw Error('Invalid pilot configuration');
 const push=createWebPushService();
 const notify=makeGateway({key:e.MATRIX_PUSH_PILOT_KEY,eligible:async()=>{
  const [u,m]=await Promise.all([User.findById(account).select('isBlocked isPhoneVerified sessionVersion').lean(),Mapping.findOne({account}).lean()]);
  return !!u&&u.isBlocked!==true&&u.isPhoneVerified===true&&(u.sessionVersion??0)===sv&&m?.matrixUserId===matrix;
 },send:()=>push.sendToUser(account,'encrypted_message')});
 await mongoose.connect(e.MONGO_URI);
 const app=express();app.disable('x-powered-by');
 app.post('/_matrix/push/v1/notify',express.json({limit:'32kb',strict:true}),async(req,res)=>{res.set('Cache-Control','no-store');const r=await notify(req.body);res.status(r.status).json(r.body);});
 app.use((err,req,res,next)=>res.status(err.status===413?413:400).json({error:'Invalid request'}));
 const server=app.listen(5001,'127.0.0.1',()=>console.log('Pilot push gateway listening on loopback port 5001'));
 server.requestTimeout=30000;server.headersTimeout=10000;
}
main().catch(()=>{console.error('Pilot gateway startup failed; check configuration and dependencies');process.exit(1);});
