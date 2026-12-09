import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
async function walk(dir){const entries=await readdir(dir,{withFileTypes:true});return (await Promise.all(entries.map(e=>e.isDirectory()?walk(join(dir,e.name)):[join(dir,e.name)]))).flat();}
try {
 const files=(await walk('dist')).filter(f=>/\.(js|css)$/.test(f));
 if(!files.length)throw Error('No built assets; run npm run build first');
 const rows=await Promise.all(files.map(async file=>{const data=await readFile(file);return {file,bytes:data.length,gzipBytes:gzipSync(data).length};}));
 console.table(rows.sort((a,b)=>b.bytes-a.bytes));console.log('Total JS/CSS bytes:',rows.reduce((a,b)=>a+b.bytes,0));console.log('Total gzip bytes:',rows.reduce((a,b)=>a+b.gzipBytes,0));
 console.log('Totals include lazy chunks; use browser Network for initial download.');
} catch(e){console.error(e.message);process.exitCode=1;}
