const fs = require('node:fs');
const path = require('node:path');
const line = "import './theme/chatTheme.css';";
function plan(source) {
  if (!/import\s+['"]\.\/theme\/dashboardTheme\.css['"]/.test(source)) throw Error('Step 3 dashboard import missing; install Step 3 first.');
  if (/import\s+['"]\.\/theme\/chatTheme\.css['"]/.test(source)) return source;
  return source.replace(/import\s+['"]\.\/theme\/dashboardTheme\.css['"];?/, match => `${match}\n${line}`);
}
function install(root) {
  const file = path.join(root,'src/main.jsx');
  for (const name of ['theme.css','chatTheme.css']) if (!fs.existsSync(path.join(root,'src/theme',name))) throw Error('Missing '+name);
  const old = fs.readFileSync(file,'utf8');
  const next = plan(old);
  if (next !== old) {
    if (!fs.existsSync(file+'.theme4.bak')) fs.copyFileSync(file,file+'.theme4.bak');
    fs.writeFileSync(file,next);
  }
}
if (require.main === module) { install(path.resolve(__dirname,'..')); console.log('Chat theme installed. Backup saved if changed.'); }
module.exports = {plan,install};
