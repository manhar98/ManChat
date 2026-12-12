export const NORMAL_EMOJIS = Object.freeze(['👍','❤️','😂','😮','😢','🙏']);
const validId = v => typeof v === 'string' && /^[a-f0-9]{24}$/.test(v);
const id = v => v && typeof v==='object' ? String(v._id||v.id||'') : String(v||'');
export function reactionSummary(reactions,self) {
  const byUser=new Map();
  for(const r of Array.isArray(reactions)?reactions:[]) {
    const user=id(r?.user);
    if(validId(user)&&NORMAL_EMOJIS.includes(r?.emoji)) byUser.set(user,r.emoji);
  }
  const groups=NORMAL_EMOJIS.map(emoji=>({emoji,count:[...byUser.values()].filter(e=>e===emoji).length})).filter(g=>g.count);
  return {groups,mine:byUser.get(self)||''};
}
export async function sendNormalReaction({apiUrl,authToken,senderId,peerId,messageId,emoji,signal,fetcher=fetch}) {
  if(!authToken||!validId(senderId)||!validId(peerId)||senderId===peerId||!validId(messageId)||!NORMAL_EMOJIS.includes(emoji)) throw Error('Invalid reaction or session');
  const res=await fetcher(`${apiUrl.replace(/\/+$/,'')}/api/messages/normal/reaction/${messageId}`,{method:'PATCH',headers:{Authorization:`Bearer ${authToken}`,'Content-Type':'application/json'},body:JSON.stringify({mode:'normal',emoji}),signal,credentials:'omit',cache:'no-store',redirect:'error'});
  if(res.status===401) throw Error('Please sign in again');
  if(res.status===403||res.status===404) throw Error('Message or contact unavailable');
  if(res.status===429) throw Error('Too many requests. Try later');
  const unconfirmed=()=>{throw Error('Reaction not confirmed. Refresh chat before retrying.');};
  if(!res.ok||res.status!==200) unconfirmed();
  const data=await res.json(), result=data?.data;
  if(data?.success!==true||id(result?.messageId)!==messageId||!Array.isArray(result.reactions)||result.reactions.length>2) unconfirmed();
  const seen=new Set();
  for(const r of result.reactions) {
    const user=id(r?.user);
    if(![senderId,peerId].includes(user)||seen.has(user)||!NORMAL_EMOJIS.includes(r?.emoji)) unconfirmed();
    seen.add(user);
  }
  return result;
}
