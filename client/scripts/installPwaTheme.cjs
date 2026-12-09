const fs = require('node:fs');
const path = require('node:path');
const marker = '<!-- ManChat theme7 offline -->';
const workerMarker = '// ManChat theme7 offline theme refresh';
const line = "import './theme/startPwaTheme.js';";
const offlineScript = `<script>(function(){var m=window.matchMedia('(prefers-color-scheme: dark)');function apply(){var p;try{p=localStorage.getItem('manchat.theme.v1')}catch(e){}var d=p==='dark'||(p!=='light'&&m.matches);document.documentElement.dataset.theme=d?'dark':'light';var meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=d?'#202c33':'#075e54'}apply();m.addEventListener('change',apply);window.addEventListener('storage',apply)})();</script>`;
const offlineStyle = `<style>html[data-theme="dark"]{color-scheme:dark}html[data-theme="dark"] body{background:#0b141a;color:#25d366}html[data-theme="dark"] p{color:#aebac1}html[data-theme="dark"] a{background:#005c4b;color:#fff} @media(prefers-color-scheme:dark){html:not([data-theme]) body{background:#0b141a;color:#25d366}html:not([data-theme]) p{color:#aebac1}html:not([data-theme]) a{background:#005c4b;color:#fff}}</style>`;
function plan(main,offline,worker){
 if(!/import\s+['"]\.\/theme\/callingTheme\.css['"]/.test(main))throw Error('Install Theme Step 6 first.');
 if(!worker.includes('// ManChat PWA4 offline fallback')||!worker.includes('// ManChat PWA6 update activation')||!worker.includes("addEventListener('push'")||!worker.includes("addEventListener('notificationclick'"))throw Error('Expected existing PWA worker; no changes made.');
 if(!offline.includes('href="/">Try Again')||!offline.includes('</head>'))throw Error('Unexpected offline page; no changes made.');
 return [main.includes(line)?main:main.trimEnd()+'\n'+line+'\n',offline.includes(marker)?offline:offline.replace('</head>',marker+offlineStyle+offlineScript+'</head>'),worker.includes(workerMarker)?worker:worker.trimEnd()+'\n'+workerMarker+'\n'];
}
function install(root){
 for(const n of ['startTheme.js','startPwaTheme.js','pwaTheme.mjs','pwaTheme.css'])if(!fs.existsSync(path.join(root,'src/theme',n)))throw Error('Missing '+n);
 const files=['src/main.jsx','public/offline.html','public/manchat-sw.js'].map(n=>path.join(root,n));
 const old=files.map(f=>fs.readFileSync(f,'utf8'));const next=plan(...old);
 files.forEach((f,i)=>{if(old[i]!==next[i]&&!fs.existsSync(f+'.theme7.bak'))fs.copyFileSync(f,f+'.theme7.bak');});
 files.forEach((f,i)=>{if(old[i]!==next[i])fs.writeFileSync(f,next[i]);});
}
if(require.main===module){install(path.resolve(__dirname,'..'));console.log('PWA theme installed. Backups saved if changed.');}
module.exports={plan,install};
