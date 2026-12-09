const fs = require('node:fs');
const path = require('node:path');
function integrate(root) {
  const specs = [
    ['server/server.js','app.use("/api/keys", require("./routes/keyDirectoryRoutes"));','app.use("/api/admin", require("./routes/adminRoutes"));', 'after'],
    ['client/src/components/PushNotificationSettings.jsx','<InstallManChat />','<AdminAccess key={"admin-"+accountId} accountId={accountId} />','before']
  ];
  const changes = specs.map(([rel,anchor,marker,mode]) => {
    const file=path.join(root,rel), original=fs.readFileSync(file,'utf8');
    const imp='import AdminAccess from "./AdminAccess.jsx";';
    const count=(s,v)=>s.split(v).length-1;
    if(count(original,anchor)!==1) throw Error('Unexpected integration anchor: '+rel);
    const n=count(original,marker), i=count(original,imp);
    if(n>1 || (mode==='before' && i!==n)) throw Error('Partial or duplicate integration: '+rel);
    let updated=original;
    if(!n) updated=mode==='after'? original.replace(anchor,anchor+'\n'+marker):imp+'\n'+original.replace(anchor,marker+anchor);
    if(updated!==original && fs.existsSync(file+'.admin1.bak')) throw Error('Backup already exists; inspect before retrying: '+rel);
    return {file,original,updated};
  });
  for(const c of changes) if(c.updated!==c.original) fs.writeFileSync(c.file+'.admin1.bak',c.original,{flag:'wx'});
  for(const c of changes) if(c.updated!==c.original) fs.writeFileSync(c.file,c.updated);
}
module.exports={integrate};
if(require.main===module){try{integrate(path.resolve(__dirname,'..'));console.log('Admin Step 1 installed. Backups saved if changed.');}catch(e){console.error(e.message);process.exitCode=1;}}
