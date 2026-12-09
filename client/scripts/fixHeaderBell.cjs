const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../src');
const ap = path.join(root, 'App.jsx');
const pp = path.join(root, 'components/Profile.jsx');
const cp = path.join(root, 'components/PushNotificationSettings.css');
const a = fs.readFileSync(ap,'utf8'), p = fs.readFileSync(pp,'utf8'), c = fs.readFileSync(cp,'utf8');
const control = '<PushNotificationSettings busy={pushBusy} onBusy={setPushBusy} />';
const count = (s,r) => [...s.matchAll(r)].length;
let A=a,P=p,C=c;
if(count(A,/<PushNotificationSettings\b/g)!==1 || !A.includes(control) || count(A,/<Profile\s/g)!==1) throw Error('Unexpected App.jsx structure; no files changed.');
if(!A.includes('notificationControl={')) A=A.replace(control,'').replace(/<Profile\s/,'<Profile\n          notificationControl={'+control+'}\n          ');
if(!A.includes('notificationControl={'+control+'}')) throw Error('Unexpected notification prop; no files changed.');
if(!P.includes('notificationControl })')) {
 if(count(P,/const Profile = \(\{ user, onLogout \}\) =>/g)!==1) throw Error('Unexpected Profile props; no files changed.');
 P=P.replace('const Profile = ({ user, onLogout }) =>','const Profile = ({ user, onLogout, notificationControl }) =>');
}
if(!P.includes('<div className="mc-header-brand"><h2>Man Chat</h2>{notificationControl}</div>') && count(P,/<h2>Man Chat<\/h2>/g)===1){
 P=P.replace(/\{notificationControl\}/g,'').replace('<h2>Man Chat</h2>','<div className="mc-header-brand"><h2>Man Chat</h2>{notificationControl}</div>');
} else if(!P.includes('<div className="mc-header-brand"><h2>Man Chat</h2>{notificationControl}</div>')) throw Error('Man Chat header not found; no files changed.');
if(!C.includes('/* mc-header-bell-v2 */')) C+='\n/* mc-header-bell-v2 */\n#root .dashboard .sidebar-header {box-sizing:border-box; padding-inline:10px; min-height:56px;}\n.mc-header-brand {display:flex;align-items:center;gap:5px;flex-shrink:0;}\n#root .dashboard .mc-header-brand h2 {margin:0;white-space:nowrap;color:white;}\n.mc-header-brand .mc-push-trigger {background:transparent;border:0;color:white;padding:3px;cursor:pointer;font-size:18px;line-height:1.2;}\n#root .dashboard .header-actions {gap:3px;}\n@media(max-width:650px){#root .dashboard .sidebar-header{padding-inline:6px;gap:3px;} .mc-header-brand{gap:2px;} #root .dashboard .mc-header-brand h2{font-size:15px;} .mc-header-brand .mc-push-trigger{font-size:16px;padding:2px;} #root .dashboard .header-actions{gap:1px;} #root .dashboard .header-actions > button{padding:1px;} #root .dashboard .header-actions img{width:24px;height:24px;}}\n';
for(const [f,old,next] of [[ap,a,A],[pp,p,P],[cp,c,C]]) if(old!==next){if(!fs.existsSync(f+'.bell-v2.bak'))fs.writeFileSync(f+'.bell-v2.bak',old);fs.writeFileSync(f,next);}
console.log('Header bell installed. Backups saved.');
