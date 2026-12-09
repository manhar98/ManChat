const fs=require('node:fs');
const path=require('node:path');
const file=path.resolve(__dirname,'server/socket/groupCallSignaling.js');
let s=fs.readFileSync(file,'utf8');
if(s.includes("require('./groupMediaLocks')")) throw Error('Voice lock already added; inspect manually.');
const changes = [
["const sessions =", "const groupLocks = require('./groupMediaLocks');\nconst sessions ="],
["if (groups.get(c.groupId)===c) groups.delete(c.groupId);", "if (groups.get(c.groupId)===c) groups.delete(c.groupId);\n  groupLocks.release(c.groupId,c);"],
["if(!reserveGroupUsers([...c.members.values()].filter(live).map(p=>p.user),c))fail('One or more users are busy');", "if(!groupLocks.acquire(groupId,c))fail('A group call is already active');\n    if(!reserveGroupUsers([...c.members.values()].filter(live).map(p=>p.user),c)){groupLocks.release(groupId,c);fail('One or more users are busy');}"]];
for(const [a,b] of changes){if(s.split(a).length!==2)throw Error('Voice file differs; no changes written. Anchor: '+a);s=s.replace(a,b);}
fs.copyFileSync(file,file+'.step3.bak',fs.constants.COPYFILE_EXCL);fs.writeFileSync(file,s);console.log('Shared group lock installed');
