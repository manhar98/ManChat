const fs=require('node:fs');
const path=require('node:path');
function once(s,from,to){if(s.split(from).length!==2)throw Error('Unexpected source: '+from);return s.replace(from,to);}
function patchApp(s){
 if(s.includes('// security-step5: app'))return s;
 s=once(s,'import React, { useState } from "react";','import React, { useState, lazy } from "react";\nimport LazyScreen from "./components/LazyScreen.jsx";');
 for(const name of ['Register','Profile','ForgotPassword'])s=once(s,`import ${name} from "./components/${name}";`,'');
 s=once(s,'function App() {',['// security-step5: app',...['Register','Profile','ForgotPassword'].map(n=>`const ${n} = lazy(() => import("./components/${n}.jsx"));`),'function App() {'].join('\n'));
 s=once(s,'    <div>\n      {user ?', '    <div>\n      <LazyScreen key={user ? "profile" : showRegister ? "register" : showForgotPassword ? "forgot" : "login"}>\n      {user ?');
 return once(s,'      )}\n    </div>','      )}\n      </LazyScreen>\n    </div>');
}
function patchAdmin(s){
 if(s.includes('// security-step5: admin'))return s;
 s=once(s,"import { useState, useRef, useEffect, useId } from 'react';","import { useState, useRef, useEffect, useId, lazy } from 'react';\nimport LazyScreen from './LazyScreen.jsx';\nimport './AdminDashboard.css';");
 s=once(s,"import AdminDashboard from './AdminDashboard.jsx';","// security-step5: admin\nconst AdminDashboard = lazy(() => import('./AdminDashboard.jsx'));");
 s=once(s,'<AdminDashboard titleId=', '{opened && <LazyScreen><AdminDashboard titleId=');
 return once(s,'open={opened}/></dialog>', 'open={opened}/></LazyScreen>}</dialog>');
}
function install(root){
 const files=[['client/src/App.jsx',patchApp],['client/src/components/AdminAccess.jsx',patchAdmin]];
 const changes=files.map(([relative,patch])=>{const file=path.join(root,relative);const old=fs.readFileSync(file,'utf8');const updated=patch(old.replace(/\r\n/g,'\n'));return {file,old,updated};});
 if(!fs.existsSync(path.join(root,'client/src/components/LazyScreen.jsx')))throw Error('Copy LazyScreen.jsx first');
 for(const c of changes)if(c.old.replace(/\r\n/g,'\n')!==c.updated){const backup=c.file+'.security5.bak';if(!fs.existsSync(backup))fs.writeFileSync(backup,c.old,{flag:'wx'});fs.writeFileSync(c.file,c.updated);}
}
module.exports={patchApp,patchAdmin,install};
if(require.main===module){try{install(path.resolve(__dirname,'..'));console.log('Security Step 5 installed.');}catch(e){console.error(e.message);process.exitCode=1;}}
