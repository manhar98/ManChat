export function checkPhoto(file){
 if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||!file.size||file.size>10485760)
   throw Error('Select a JPG, PNG or WebP photo up to 10 MB.');
}
export function crop(w,h,zoom=1,x=50,y=50){
 if(![w,h,zoom,x,y].every(Number.isFinite)||w<=0||h<=0||zoom<1||zoom>3||x<0||x>100||y<0||y>100)throw Error('Invalid crop');
 const size=Math.min(w,h)/zoom;
 return [(w-size)*x/100,(h-size)*y/100,size,size];
}
export function drawSticker(canvas,photo,{zoom,x,y,round,label}){
 const ctx=canvas.getContext('2d');
 ctx.clearRect(0,0,512,512);
 if(!photo)return;
 ctx.save();
 try{
   ctx.beginPath();
   if(round)ctx.arc(256,256,242,0,Math.PI*2);
   else ctx.roundRect(14,14,484,484,76);
   ctx.lineWidth=20;
   ctx.strokeStyle='white';
   ctx.stroke();
   ctx.clip();
   ctx.drawImage(photo,...crop(photo.width,photo.height,zoom,x,y),14,14,484,484);
   if(label.trim()){
     ctx.textAlign='center';
     ctx.textBaseline='middle';
     ctx.font='bold 54px sans-serif';
     ctx.strokeStyle='#0a151c';
     ctx.lineJoin='round';
     ctx.lineWidth=10;
     ctx.fillStyle='#fff';
     ctx.strokeText(label.trim(),256,367,round?336:420);
     ctx.fillText(label.trim(),256,367,round?336:420);
   }
 }finally{ctx.restore()}
}
export function stickerFile(canvas){
 return new Promise((resolve,reject)=>canvas.toBlob(blob=>{
   if(!blob?.size||blob.type!=='image/png'||blob.size>10485760)return reject(Error('Could not create sticker.'));
   resolve(new File([blob],'ManChat-sticker.png',{type:'image/png'}));
 },'image/png'));
}
