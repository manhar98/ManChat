import test from 'node:test';
import assert from 'node:assert/strict';
import {validateNormalFile,sendNormalMedia} from '../src/utils/normalMediaApi.mjs';
import {attachmentFiles} from '../src/utils/advancedAttachmentOptions.mjs';
for(const type of ['audio/mpeg','audio/mp3','audio/wav','audio/x-wav']){
 test(type+' file and caption use normal media endpoint',async()=>{
  assert.ok(attachmentFiles.find(f=>f.id==='audio').accept.includes(type));
  const file=new File(['sample'],'test.'+(type.includes('wav')?'wav':'mp3'),{type});
  assert.equal(validateNormalFile(file),'audio');
  const senderId='a'.repeat(24),receiverId='b'.repeat(24);
  const item=await sendNormalMedia({file,authToken:'test',senderId,receiverId,apiUrl:'https://example.test',text:'Hello',fetcher:async(url,opts)=>{
   assert.ok(url.endsWith('/normal/send-media'));
   assert.equal(opts.body.get('mode'),'normal');
   assert.equal(opts.body.get('file').type,type);
   return {ok:true,status:201,json:async()=>({success:true,data:{_id:'c'.repeat(24),sender:senderId,receiver:receiverId,text:'Hello',isVoiceMessage:false,messageType:'audio',attachment:{publicId:'sample'}}})};
  }});
  assert.equal(item.isVoiceMessage,false);
 });
}
test('WebM voice, empty files and oversized files rejected by ordinary picker',()=>{
 for(const [type,size] of [['audio/webm',8],['audio/mpeg',0],['audio/wav',10485761]])assert.throws(()=>validateNormalFile(new File([new Uint8Array(size)],'x.wav',{type})));
});
