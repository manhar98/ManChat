const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
function plan(html, main) {
  const tags = [...html.matchAll(/<meta\b[^>]*\bname=["']viewport["'][^>]*>/gi)];
  if (tags.length !== 1) throw Error('Expected exactly one viewport meta tag; no files changed.');
  const tag = tags[0][0];
  if (!/\bcontent=["'][^"']*["']/i.test(tag)) throw Error('Viewport content missing.');
  const nextTag = tag.replace(/(\bcontent=)(["'])(.*?)\2/i, (_, prefix, q, content) => {
    const parts = content.split(',').map(x=>x.trim()).filter(Boolean).filter(x=>!/^viewport-fit\s*=/i.test(x));
    return prefix+q+[...parts,'viewport-fit=cover'].join(', ')+q;
  });
  const line = "import './styles/pwaLayout.css';";
  const nextMain = main.includes(line) ? main : main.trimEnd()+'\n\n'+line+'\n';
  return [html.replace(tag,nextTag), nextMain];
}
function install() {
  const files = ['index.html','src/main.jsx'].map(f=>path.join(root,f));
  if (!fs.existsSync(path.join(root,'src/styles/pwaLayout.css'))) throw Error('Missing pwaLayout.css');
  const old = files.map(f=>fs.readFileSync(f,'utf8'));
  const next = plan(...old);
  files.forEach((f,i)=>{ if(old[i]!==next[i] && !fs.existsSync(f+'.pwa3.bak')) fs.copyFileSync(f,f+'.pwa3.bak'); });
  files.forEach((f,i)=>{ if(old[i]!==next[i]) fs.writeFileSync(f,next[i]); });
  console.log('PWA layout installed. Backups saved.');
}
if(require.main===module) install();
module.exports={plan};
