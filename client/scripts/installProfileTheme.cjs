const fs = require('node:fs');
const path = require('node:path');
const line = "import './theme/profileTheme.css';";
function plan(source) {
  if (!/import\s+['"]\.\/theme\/chatTheme\.css['"]/.test(source)) throw Error('Step 4 chat import missing; install Step 4 first.');
  if (/import\s+['"]\.\/theme\/profileTheme\.css['"]/.test(source)) return source;
  return source.replace(/import\s+['"]\.\/theme\/chatTheme\.css['"];?/, match => `${match}\n${line}`);
}
function install(root) {
  const file = path.join(root,'src/main.jsx');
  for (const name of ['theme.css','profileTheme.css']) if (!fs.existsSync(path.join(root,'src/theme',name))) throw Error('Missing '+name);
  const old = fs.readFileSync(file,'utf8');
  const next = plan(old);
  if (next !== old) {
    if (!fs.existsSync(file+'.theme5.bak')) fs.copyFileSync(file,file+'.theme5.bak');
    fs.writeFileSync(file,next);
  }
}
if (require.main === module) { install(path.resolve(__dirname,'..')); console.log('Profile and auth theme installed. Backup saved if changed.'); }
module.exports = {plan,install};
