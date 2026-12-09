'use strict';
const {randomUUID}=require('node:crypto');
function createMonitoring({write=line=>console.info(line),ready=()=>false,now=Date.now,id=randomUUID}={}){
 let windowStart=now(),count=0;
 function log(event,status,requestId){
  const t=now(); if(t-windowStart>=60000){windowStart=t;count=0;} if(count>=120)return; count++;
  try{write(JSON.stringify({time:new Date(t).toISOString(),event,status,requestId}));}catch{/* logging must not break requests */}
 }
 function request(req,res,next){
  const requestId=id();res.locals.securityRequestId=requestId;res.set('X-Request-Id',requestId);
  const login=req.method==='POST'&&req.path==='/api/auth/login';
  res.once('finish',()=>{const s=res.statusCode;if(login&&[400,401,403,429].includes(s))log('login.rejected',s,requestId);else if(s===429)log('request.rate_limited',s,requestId);else if(s>=500)log('http.server_error',s,requestId);});next();
 }
 function health(req,res){let ok=false;try{ok=ready()===true;}catch{}res.set('Cache-Control','no-store');return res.status(ok?200:503).json({success:ok,status:ok?'ready':'unavailable'});}
 function notFound(req,res){return res.status(404).json({success:false,message:'API route not found',requestId:res.locals.securityRequestId});}
 function error(err,req,res,next){if(res.headersSent)return next(err);let status=500;const candidate=err?.statusCode??err?.status;if([400,401,403,404,413,415,422,429,503].includes(candidate))status=candidate;if(err?.type==='entity.parse.failed')status=400;if(err?.type==='entity.too.large'||err?.code==='LIMIT_FILE_SIZE')status=413;const messages={400:'Invalid request',401:'Authentication required',403:'Access denied',404:'Not found',413:'Request too large',415:'Unsupported content',422:'Invalid request',429:'Too many requests',503:'Service unavailable',500:'Internal server error'};return res.status(status).json({success:false,message:messages[status],requestId:res.locals.securityRequestId});}
 return {request,health,notFound,error};
}
module.exports={createMonitoring};
