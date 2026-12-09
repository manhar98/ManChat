'use strict';
// Run from any folder. Exact anchors prevent silent edits to unfamiliar code.
const fs=require('node:fs'), path=require('node:path');
const base=path.resolve(__dirname,'../socket');
const imp="const { queueVideoCallNotification } = require('../services/videoCallNotification');";
const specs=[
 ['callSignaling.js',"          for (const id of recipients) io.to(id).emit('call_incoming', callData(c));", "          queueVideoCallNotification({callId:c.id,sender:userId,recipient:receiverId,isRinging:()=>c.status==='ringing'&&c.callType==='video'});"],
 ['groupVideoCallSignaling.js',"      for(const p of c.members.values())if(p.status==='invited')emitTo(io,p.invites,'group_video_call_incoming',snapshot(c));", "      for(const p of c.members.values())if(p.status==='invited')queueVideoCallNotification({callId:c.id,sender:userId,recipient:p.user,group:groupId,isRinging:()=>c.status==='active'&&p.status==='invited'});"]
];
function patch(source,anchor,hook){
 if(source.includes(imp)&&source.includes(hook.trim()))return source;
 if(source.includes('queueVideoCallNotification'))throw new Error('Existing partial integration; inspect manually');
 if(source.split(anchor).length!==2)throw new Error('Expected signaling anchor not found exactly once');
 const eol=source.includes('\r\n')?'\r\n':'\n';
 return source.replace(anchor,anchor+eol+hook).replace(/^(\s*['"]use strict['"];[^\S\r\n]*\r?\n)?/, m=>m+imp+eol);
}
function install(){
 const changes=specs.map(([name,anchor,hook])=>{const file=path.join(base,name),old=fs.readFileSync(file,'utf8');return {file,old,next:patch(old,anchor,hook)};});
 for(const {file,old,next} of changes){if(old===next)continue;fs.writeFileSync(file+'.step8.bak',old,{flag:'wx'});}
 for(const {file,old,next} of changes){if(old!==next)fs.writeFileSync(file,next);}
 console.log('Video notification hooks installed (or already present).');
}
if(require.main===module){try{install();}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={patch,specs};
