// Only recognized passive media containers; never render HTML, SVG or documents.
export function previewType(data,name){
 const b=new Uint8Array(data); const n=String(name).toLowerCase().replace(/\.download$/,'');
 const at=(i,s)=>[...s].every((c,j)=>b[i+j]===c.charCodeAt(0));
 const ext=s=>n.endsWith('.'+s);
 if((ext('jpg')||ext('jpeg'))&&b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';
 if(ext('png')&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v))return 'image/png';
 if(ext('gif')&&(at(0,'GIF87a')||at(0,'GIF89a')))return 'image/gif';
 if(ext('webp')&&at(0,'RIFF')&&at(8,'WEBP'))return 'image/webp';
 if(ext('wav')&&at(0,'RIFF')&&at(8,'WAVE'))return 'audio/wav';
 if(ext('ogg')&&at(0,'OggS'))return 'audio/ogg';
 if(ext('mp3')&&(at(0,'ID3')||(b[0]===255&&(b[1]&224)===224)))return 'audio/mpeg';
 if(b[0]===26&&b[1]===69&&b[2]===223&&b[3]===163&&ext('webm'))return n.startsWith('voice-message.')?'audio/webm':'video/webm';
 if(at(4,'ftyp')&&ext('mp4'))return 'video/mp4';
 if(at(4,'ftyp')&&ext('m4a'))return 'audio/mp4';
 return null;
}
