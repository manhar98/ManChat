const fs=require('node:fs'),path=require('node:path');
function integrate(root){const file=path.join(root,'server/server.js');const old=fs.readFileSync(file,'utf8');if(old.includes('SECURITY_STEP_1'))return;const before=old.replace(/\r\n/g,'\n');const anchor='const jwt = require("jsonwebtoken");';const start='io.use(async (socket, next) => {';const end='io.on("connection", (socket) => {';if(before.split(anchor).length!==2||before.split(start).length!==2||before.split(end).length!==2||before.indexOf(start)>before.indexOf(end))throw Error('Unexpected server.js structure; no changes made');const a=before.indexOf(start),b=before.indexOf(end);const original=before.slice(a,b);if(!original.includes('jwt.verify(token, process.env.JWT_SECRET)')||!original.includes('socket.userId = String(user._id);'))throw Error('Unexpected socket auth; no changes made');const updated=(before.slice(0,a)+`// SECURITY_STEP_1
io.use(async (socket,next)=>{
  try {
    const claims=verifyToken(socket.handshake.auth?.token);
    const user=await User.findById(claims.id).select('_id isBlocked isPhoneVerified sessionVersion').lean();
    if(!allowed(user,claims))throw Error('Access denied');
    socket.userId=String(user._id);
    socket.data.sessionExpires=claims.exp;
    next();
  } catch {next(new Error('Socket authentication failed; please login again'));}
});
`+before.slice(b)).replace(anchor,'const {verifyToken,allowed,validSecret}=require("./utils/sessionSecurity");\nvalidSecret();').replace(end,end+`\n  const expiryTimer=setTimeout(()=>socket.disconnect(true),Math.max(0,socket.data.sessionExpires*1000-Date.now()));\n  socket.once('disconnect',()=>clearTimeout(expiryTimer));`);fs.writeFileSync(file+'.security1.bak',old,{flag:'wx'});fs.writeFileSync(file,updated);}
module.exports={integrate};if(require.main===module){try{integrate(path.resolve(__dirname,'..'));console.log('Security Step 1 installed.');}catch(e){console.error(e.message);process.exitCode=1;}}
