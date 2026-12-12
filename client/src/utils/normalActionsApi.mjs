const id = v => v && typeof v === 'object' ? String(v._id || v.id || '') : String(v || '');
const validId = v => typeof v === 'string' && /^[a-f0-9]{24}$/.test(v);
export function isNormalText(item) { return !!item && !item.isDeletedForEveryone && !item.attachment && (!item.messageType || item.messageType === 'text') && typeof item.text === 'string' && !!item.text.trim(); }
export async function normalAction({apiUrl,authToken,senderId,peerId,messageId,action,text,receiverId,signal,fetcher=fetch}) {
  if (!authToken || !validId(senderId) || !validId(peerId) || senderId === peerId || !validId(messageId)) throw Error('Invalid message or session');
  let path,method='PATCH',body;
  switch (action) {
    case 'edit':
      if (typeof text !== 'string' || !text.trim() || text.length > 5000) throw Error('Invalid message text');
      path = `normal/edit/${messageId}`; body = {mode:'normal',text:text.trim()}; break;
    case 'forward':
      if (!validId(receiverId) || receiverId === senderId) throw Error('Select a recipient');
      path = 'normal/forward'; method='POST'; body={mode:'normal',messageId,receiverId}; break;
    case 'me': path=`delete-for-me/${messageId}`; break;
    case 'everyone': path=`delete-for-everyone/${messageId}`; break;
    default: throw Error('Invalid action');
  }
  const res = await fetcher(`${apiUrl.replace(/\/+$/,'')}/api/messages/${path}`,{method,headers:{Authorization:`Bearer ${authToken}`,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal,credentials:'omit',cache:'no-store',redirect:'error'});
  if (!res.ok) {
    if (res.status === 401) throw Error('Please sign in again');
    if (res.status === 403 || res.status === 404) throw Error('Message or contact unavailable; edit time may have expired');
    if (res.status === 429) throw Error('Too many requests. Try later');
    throw Error('Action not confirmed. Check chat before retrying.');
  }
  const data=await res.json(), item=data?.data;
  const unconfirmed=()=>{throw Error('Action not confirmed. Check chat before retrying.');};
  if (data?.success !== true || res.status !== (action==='forward'?201:200)) unconfirmed();
  if (action==='edit' && (!item || id(item._id)!==messageId || id(item.sender)!==senderId || id(item.receiver)!==peerId || item.text!==text.trim() || !isNormalText(item))) unconfirmed();
  if (action==='forward' && (!item || !validId(id(item._id)) || id(item._id)===messageId || id(item.sender)!==senderId || id(item.receiver)!==receiverId || item.isForwarded!==true || !isNormalText(item))) unconfirmed();
  return item;
}
