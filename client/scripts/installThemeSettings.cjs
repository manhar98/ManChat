const fs = require('node:fs');
const path = require('node:path');
function integrate(source) {
  const imp = "import ThemeSettings from './ThemeSettings.jsx';";
  const tag = '<ThemeSettings />';
  const anchor = '<InstallManChat />';
  const count = (s, x) => s.split(x).length - 1;
  if (count(source, imp) === 1 && count(source, tag) === 1) return source;
  if (source.includes('ThemeSettings') || count(source, anchor) !== 1 || !source.includes('mc-push-settings')) throw Error('Unexpected settings structure. No files changed.');
  return imp + '\n' + source.replace(anchor, tag + '\n' + anchor);
}
function install(root) {
  const file = path.join(root,'src/components/PushNotificationSettings.jsx');
  for (const rel of ['src/components/ThemeSettings.jsx','src/components/ThemeSettings.css','src/theme/useTheme.js']) if (!fs.existsSync(path.join(root,rel))) throw Error('Missing '+rel);
  const original=fs.readFileSync(file,'utf8'); const next=integrate(original);
  if(next===original) return false;
  const backup=file+'.theme2.bak';
  if(!fs.existsSync(backup)) fs.copyFileSync(file,backup);
  fs.writeFileSync(file,next); return true;
}
module.exports={integrate,install};
if(require.main===module) { try { console.log(install(path.resolve(__dirname,'..'))?'Theme settings installed. Backup saved.':'Theme settings already installed.'); } catch(e){console.error(e.message);process.exitCode=1;} }
