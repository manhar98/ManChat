const fs = require('node:fs');
const path = require('node:path');
const file = path.resolve(__dirname, '../src/components/PushNotificationSettings.jsx');
const old = fs.readFileSync(file, 'utf8');
const imp = "import InstallManChat from './InstallManChat.jsx';";
const tag = '<InstallManChat />';
if (old.includes(imp) && old.includes(tag)) { console.log('PWA install button already installed.'); process.exit(0); }
const anchor = '</section></dialog>';
if (old.includes(imp) || old.includes(tag) || old.split(anchor).length !== 2 || !old.includes('mc-push-settings')) throw Error('Unexpected settings structure. No files changed.');
for (const name of ['InstallManChat.jsx','InstallManChat.css']) if (!fs.existsSync(path.join(path.dirname(file),name))) throw Error('Missing '+name);
if (!fs.existsSync(file+'.pwa2.bak')) fs.copyFileSync(file,file+'.pwa2.bak');
fs.writeFileSync(file, imp+'\n'+old.replace(anchor,tag+anchor));
console.log('PWA install button installed. Backup saved.');
