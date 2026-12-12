import {validateNormalFile} from './normalMediaApi.mjs';
import {validateVoiceFile} from './normalVoiceApi.mjs';
const id=v=>String(typeof v==='object'&&v!==null?v._id||v.id||'':v||'');
const validId=v=>typeof v==='string'&&/^[a-f0-9]{24}$/i.test(v);
export function groupMediaRequest(groupId,{file,text='',voice=false}={}) {
  if(!validId(groupId)||typeof text!=='string'||text.length>5000||typeof voice!=='boolean'||(voice&&text!=='')) throw Error('Invalid group media request');
  const kind=voice?(validateVoiceFile(file),'audio'):validateNormalFile(file);
  const body=new FormData();
  body.append('mode',voice?'normal-voice':'normal');body.append('text',text.trim());body.append('file',file,file.name);
  return {path:`/api/groups/${groupId}/normal/${voice?'send-voice':'send-media'}`,method:'POST',body,kind};
}
export function validateGroupMediaResponse(data,{groupId,userId,kind,text=''}) {
  const m=data?.data;
  if(data?.success!==true||!validId(id(m?._id))||id(m.group)!==groupId||id(m.sender)!==userId||m.messageType!==kind||!m.attachment||Boolean(m.isVoiceMessage)!==(kind==='audio')||(text.trim()&&m.text!==text.trim())) throw Error('Upload not confirmed. Check group history before retrying.');
  return m;
}
