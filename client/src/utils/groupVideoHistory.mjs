const id = v => String(v?._id ?? v ?? '');
const valid = v => /^[a-f0-9]{24}$/i.test(v);
export function videoHistoryEntry(call, userId, groupId) {
  if (!call || call.callType !== 'video' || id(call.group)!==groupId || !valid(id(call._id)) || !['ended','cancelled','failed'].includes(call.status) || !Array.isArray(call.participants)) return null;
  const self=call.participants.find(p=>id(p?.user)===userId);
  if (!self) return null;
  const outgoing=id(call.host)===userId;
  const connected=!!self.joinedAt && !!call.connectedAt;
  const status=self.status==='missed'?'Missed':self.status==='declined'?'Rejected':call.status==='failed'?'Failed':connected?'Completed':call.status==='cancelled'?'Cancelled':'Not answered';
  return {id:id(call._id),direction:outgoing?'Outgoing':'Incoming',status,connected,seconds:Number.isSafeInteger(call.duration)&&call.duration>=0?call.duration:0,startedAt:call.startedAt,participants:call.participants.length};
}
export function formatVideoDuration(n) {
  n=Number.isSafeInteger(n)&&n>=0?n:0;
  return `${n>=3600?Math.floor(n/3600)+':':''}${String(Math.floor(n/60)%60).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;
}
export const mergeVideoHistory=(old,fresh)=>[...new Map([...old,...fresh].map(r=>[r.id,r])).values()];
export const filterVideoHistory=(rows,filter)=>rows.filter(r=>filter==='All'||r.status===filter||r.direction===filter);
export async function fetchVideoHistory({api,groupId,userId,token,page=1,signal,fetcher=fetch}) {
  if(!valid(groupId)||!valid(userId)||!token||!Number.isInteger(page)||page<1||page>1000)throw new Error('Invalid group, login or page');
  const response=await fetcher(`${api.replace(/\/$/,'')}/api/group-video-calls/${encodeURIComponent(groupId)}/history?page=${page}`,{headers:{Authorization:`Bearer ${token}`},signal,cache:'no-store'});
  const body=await response.json().catch(()=>null);
  if(!response.ok||body?.success!==true||!Array.isArray(body.data))throw new Error(body?.message||`Video history unavailable (${response.status})`);
  return {rows:body.data.map(c=>videoHistoryEntry(c,userId,groupId)).filter(Boolean),hasMore:body.hasMore===true&&page<1000};
}
