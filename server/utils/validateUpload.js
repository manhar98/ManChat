const types = Object.freeze({jpg:['image/jpeg'],png:['image/png'],webp:['image/webp'],gif:['image/gif'],mp4:['video/mp4'],webm:['video/webm','audio/webm'],mp3:['audio/mpeg','audio/mp3'],wav:['audio/wav','audio/x-wav'],pdf:['application/pdf'],docx:['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],xlsx:['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']});
const images = ['jpg','png','webp','gif'];
function fail(message,statusCode=400){return Object.assign(new Error(message),{statusCode});}
async function validateUpload(file,{profile=false,detect=async buffer=>(await import('file-type')).fileTypeFromBuffer(buffer)}={}){
 if(!Buffer.isBuffer(file?.buffer)||!file.buffer.length) throw fail('Please select a file');
 if(file.buffer.length>(profile?5:10)*1024*1024) throw fail('File is too large',413);
 const mime=String(file.mimetype||'').split(';')[0].trim().toLowerCase();
 let detected; try{detected=await detect(file.buffer);}catch{throw fail('Invalid file content',415);}
 const ext=detected?.ext;
 if(!Object.hasOwn(types,ext)||!types[ext].includes(mime)||(profile&&!images.includes(ext))) throw fail('Unsupported or mismatched file content',415);
 const name=String(file.originalname||'file').split(/[\\/]/).pop().replace(/[\p{C}]/gu,'').trim();
 file.originalname=Array.from(name||'file').slice(0,180).join('');
 file.mimetype=mime; file.size=file.buffer.length;
 return detected;
}
module.exports={validateUpload};
