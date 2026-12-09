const fs = require('node:fs');
const path = require('node:path');
const line = "import './theme/callingTheme.css';";
function plan(source) {
  if (!/import\s+['"]\.\/theme\/profileTheme\.css['"]/.test(source)) throw Error('Step 5 profile import missing; install Step 5 first.');
  if (/import\s+['"]\.\/theme\/callingTheme\.css['"]/.test(source)) return source;
  return source.replace(/import\s+['"]\.\/theme\/profileTheme\.css['"];?/, match => `${match}\n${line}`);
}
function install(root) {
  const file = path.join(root,'src/main.jsx');
  for (const name of ['theme.css','callingTheme.css']) if (!fs.existsSync(path.join(root,'src/theme',name))) throw Error('Missing '+name);
  const old = fs.readFileSync(file,'utf8');
  const next = plan(old);
  if (next !== old) {
    if (!fs.existsSync(file+'.theme6.bak')) fs.copyFileSync(file,file+'.theme6.bak');
    fs.writeFileSync(file,next);
  }
}
if (require.main === module) { install(path.resolve(__dirname,'..')); console.log('Calling and status theme installed. Backup saved if changed.'); }
module.exports = {plan,install};
