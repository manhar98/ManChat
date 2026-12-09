'use strict';
// Run from any folder. Exact anchors prevent silent edits to unfamiliar code.
const fs=require('node:fs'), path=require('node:path');
const base=path.resolve(__dirname,'../socket');
const imp="const { queueVoiceCallNotification } = require('../services/voiceCallNotification');";
const specs=[
 ['callSignaling.js',"          io.to(receiverId).emit('call_incoming', callData(c));", "          queueVoiceCallNotification({callId:c.id,sender:userId,recipient:receiverId,isRinging:()=>c.status==='ringing'});"],
 ['groupCallSignaling.js',"      for(const p of c.members.values())if(p.status==='invited')emitTo(io,p.invites,'group_call_incoming',snapshot(c));", "      for(const p of c.members.values())if(p.status==='invited')queueVoiceCallNotification({callId:c.id,sender:userId,recipient:p.user,group:groupId,isRinging:()=>c.status==='active'&&p.status==='invited'});"]
];
function patch(source,anchor,hook){
 if(source.includes(imp)&&source.includes(hook.trim()))return source;
 if(source.includes('queueVoiceCallNotification'))throw new Error('Existing partial integration; inspect manually');
 if(source.split(anchor).length!==2)throw new Error('Expected signaling anchor not found exactly once');
 const eol=source.includes('\r\n')?'\r\n':'\n';
 return imp+eol+source.replace(anchor,anchor+eol+hook);
}
function install(){
 const changes=specs.map(([name,anchor,hook])=>{const file=path.join(base,name),old=fs.readFileSync(file,'utf8');return {file,old,next:patch(old,anchor,hook)};});
 for(const {file,old,next} of changes){if(old===next)continue;fs.writeFileSync(file+'.step7.bak',old,{flag:'wx'});}
 for(const {file,old,next} of changes){if(old!==next)fs.writeFileSync(file,next);}
 console.log('Voice notification hooks installed (or already present).');
}
if(require.main===module){try{install();}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={patch,specs};
