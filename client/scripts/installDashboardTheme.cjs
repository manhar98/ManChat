const fs = require('node:fs');
const path = require('node:path');
const line = "import './theme/dashboardTheme.css';";
function plan(source) {
  if (!/import\s+['"]\.\/theme\/startTheme\.js['"]/.test(source)) throw Error('Step 1 theme import missing; install Step 1 first.');
  if (/import\s+['"]\.\/theme\/dashboardTheme\.css['"]/.test(source)) return source;
  return source.replace(/import\s+['"]\.\/theme\/startTheme\.js['"];?/, match => `${match}\n${line}`);
}
function install(root) {
  const file = path.join(root,'src/main.jsx');
  for (const name of ['theme.css','dashboardTheme.css']) if (!fs.existsSync(path.join(root,'src/theme',name))) throw Error('Missing '+name);
  const old = fs.readFileSync(file,'utf8');
  const next = plan(old);
  if (next !== old) {
    if (!fs.existsSync(file+'.theme3.bak')) fs.copyFileSync(file,file+'.theme3.bak');
    fs.writeFileSync(file,next);
  }
}
if (require.main === module) { install(path.resolve(__dirname,'..')); console.log('Dashboard theme installed. Backup saved if changed.'); }
module.exports = {plan,install};
