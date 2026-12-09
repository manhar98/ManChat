const fs=require('node:fs');
const path=require('node:path');
const file=path.join(__dirname,'client','src','components','GroupChat.jsx');
let s=fs.readFileSync(file,'utf8');
if(s.includes('import GroupVideoHistory from')){console.log('Video history already installed; verify UI.');process.exit(0);}
const edits=[
 ['import GroupCallHistory from "./GroupCallHistory.jsx";','import GroupCallHistory from "./GroupCallHistory.jsx";\nimport GroupVideoHistory from "./GroupVideoHistory.jsx";'],
 ['const [showHistory,setShowHistory]=useState(false);','const [showHistory,setShowHistory]=useState(false);const [showVideoHistory,setShowVideoHistory]=useState(false);'],
 ['onClick={()=>setShowHistory(v=>!v)}>History</button>','onClick={()=>{setShowVideoHistory(false);setShowHistory(v=>!v);}}>History</button><button type="button" disabled={!mine} onClick={()=>{setShowHistory(false);setShowVideoHistory(v=>!v);}}>Video History</button>'],
 ['{showHistory&&mine&&<GroupCallHistory key={`${groupId}:${userId}`} groupId={groupId} userId={userId} onClose={()=>setShowHistory(false)}/>}','{showHistory&&mine&&<GroupCallHistory key={`${groupId}:${userId}`} groupId={groupId} userId={userId} onClose={()=>setShowHistory(false)}/>}\n    {showVideoHistory&&mine&&<GroupVideoHistory groupId={groupId} userId={userId} groupName={group?.name} onClose={()=>setShowVideoHistory(false)}/>}']
];
for(const [a,b] of edits){if(s.split(a).length!==2){console.error('Patch anchor mismatch. No changes written. Merge manually:',a);process.exit(1);}s=s.replace(a,b);}
fs.copyFileSync(file,file+'.step10.bak',fs.constants.COPYFILE_EXCL);fs.writeFileSync(file,s);console.log('Group video history installed; backup created.');
