import {useEffect,useRef,useState,useLayoutEffect} from 'react';
import {checkPhoto,drawSticker,stickerFile} from '../utils/sticker7.mjs';
import './Sticker7.css';

const initial={zoom:1,x:50,y:50,round:true,label:''};
export function StickerPicker({blocked,onChoose}){
 const output=useRef(null),dialog=useRef(null),canvas=useRef(null),generation=useRef(0),bitmap=useRef(null);
 const [edit,setEdit]=useState(initial);
 const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const disabled=useRef(blocked);
 useLayoutEffect(()=>{disabled.current=blocked},[blocked]);
 function release(){
   generation.current++;
   bitmap.current?.close();
   bitmap.current=null;
 }
 useEffect(()=>()=>{generation.current++;bitmap.current?.close()},[]);
 function reset(){
   release();setEdit(initial);setBusy(false);setReady(false);setError('');
   canvas.current?.getContext('2d')?.clearRect(0,0,512,512);
 }
 useLayoutEffect(()=>{
   if(!ready)return;
   try{drawSticker(canvas.current,bitmap.current,edit)}
   catch{queueMicrotask(()=>{setReady(false);setError('Cannot draw this image. Try a smaller JPG.');})}
 },[ready,edit]);
 async function choose(e){
   const file=e.target.files?.[0];
   e.target.value='';
   if(!file)return;
   reset();
   const seq=generation.current;
   setBusy(true);
   try{
     checkPhoto(file);
     const image=await createImageBitmap(file);
     if(seq!==generation.current){image.close();return}
     if(image.width*image.height>50000000){image.close();throw Error('Choose a photo below 50 megapixels.')}
     bitmap.current=image;
     setReady(true);
   }catch(err){if(seq===generation.current)setError(err.name==='Error'?err.message:'Cannot read photo. Try a smaller JPG.')}
   finally{if(seq===generation.current)setBusy(false)}
 }
 async function attach(){
   if(!ready||blocked||busy)return;
   const seq=generation.current;
   setBusy(true);
   try{
     const file=await stickerFile(canvas.current);
     if(seq!==generation.current||disabled.current||!dialog.current?.open)return;
     const transfer=new DataTransfer();
     transfer.items.add(file);
     output.current.files=transfer.files;
     output.current.dispatchEvent(new Event('change',{bubbles:true}));
     dialog.current?.close();
   }catch{if(seq===generation.current)setError('Could not attach sticker. Try another photo or browser.')}
   finally{if(seq===generation.current)setBusy(false)}
 }
 return <>
  <button type="button" className="mc-aa-file mc4-trigger" disabled={blocked}
    onClick={()=>{reset();dialog.current.showModal()}}>
   <span className="mc-aa-icon" aria-hidden="true">✨</span>
   <span className="mc-aa-label"><strong>New sticker</strong><small>{blocked?'Finish current draft first':'Create from photo'}</small></span>
  </button>
  <input ref={output} hidden type="file" accept="image/png" onChange={onChoose}/>
  <dialog className="mc4-dialog mc7-editor" ref={dialog} aria-label="New sticker" onClose={reset}
    onKeyDown={e=>{if(e.key==='Escape')e.stopPropagation()}}>
   <strong>New sticker</strong>
   <label>Photo · JPG, PNG or WebP up to 10 MB
    <input type="file" disabled={busy} accept="image/jpeg,image/png,image/webp" onChange={choose}/>
   </label>
   <canvas hidden={!ready} width="512" height="512" ref={canvas} aria-label="Sticker preview"/>
   {ready&&<fieldset disabled={busy}>
    <legend>Adjust sticker</legend>
    <button type="button" aria-pressed={edit.round} onClick={()=>setEdit({...edit,round:!edit.round})}>
     {edit.round?'Switch to rounded square':'Switch to circle'}
    </button>
    {['zoom','x','y'].map((key,i)=><label key={key}>{['Zoom','Horizontal','Vertical'][i]}
     <input type="range" min={i?0:1} max={i?100:3} step={i?1:0.05} value={edit[key]}
       onChange={e=>setEdit({...edit,[key]:Number(e.target.value)})}/>
    </label>)}
    <label>Sticker text (optional)<input maxLength={32} value={edit.label} onChange={e=>setEdit({...edit,label:e.target.value})}/></label>
   </fieldset>}
   {busy&&<small role="status">Processing…</small>}
   {error&&<p role="alert">{error}</p>}
   <footer>
    <button type="button" onClick={()=>dialog.current.close()}>Cancel</button>
    <button type="button" className="mc7-add" disabled={!ready||blocked||busy} onClick={attach}>Add sticker</button>
   </footer>
  </dialog>
 </>;
}
