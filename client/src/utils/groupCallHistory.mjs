const id = value => String(value?._id ?? value ?? '');
export function historyEntry(call, userId) {
  const self = call.participants?.find(p => id(p.user) === id(userId));
  if (!self || !['ended','cancelled','failed'].includes(call.status)) return null;
  const outgoing = id(call.host) === id(userId);
  const status = self.status === 'missed' ? 'Missed' : self.status === 'declined' ? 'Declined' : call.status === 'failed' ? 'Failed' : call.status === 'cancelled' ? 'Cancelled' : outgoing && !call.connectedAt ? 'Not answered' : self.joinedAt ? 'Completed' : 'Not answered';
  const seconds = Number.isSafeInteger(call.duration) && call.duration >= 0 ? call.duration : 0;
  return { id:id(call._id), direction:outgoing?'Outgoing':'Incoming', status, startedAt:call.startedAt, endedAt:call.endedAt, seconds, participants:call.participants.length, connected:!!self.joinedAt && !!call.connectedAt };
}
export function formatDuration(seconds) {
  const n = Number.isSafeInteger(seconds) && seconds >= 0 ? seconds : 0;
  const s = String(n%60).padStart(2,'0');
  const m = String(Math.floor(n/60)%60).padStart(2,'0');
  return n>=3600 ? `${Math.floor(n/3600)}:${m}:${s}` : `${m}:${s}`;
}
export function mergeHistory(old, fresh) {
  return [...new Map([...old,...fresh].map(row=>[row.id,row])).values()];
}
export function filterHistory(rows, filter) {
  return rows.filter(row=>filter==='All'||(filter==='Missed'?row.status==='Missed':row.direction===filter));
}
export async function fetchHistory({api,groupId,userId,token,page=1,signal,fetcher=fetch}) {
  if (!token || !/^[a-f0-9]{24}$/i.test(groupId) || !userId) throw new Error('Group or login unavailable');
  const response=await fetcher(`${api.replace(/\/$/,'')}/api/group-calls/${encodeURIComponent(groupId)}/history?page=${page}`,{headers:{Authorization:`Bearer ${token}`},signal,cache:'no-store'});
  const body=await response.json().catch(()=>null);
  if (!response.ok || body?.success!==true || !Array.isArray(body.data)) throw new Error(body?.message||`History unavailable (${response.status})`);
  return {rows:body.data.filter(c=>id(c.group)===groupId).map(c=>historyEntry(c,userId)).filter(Boolean),hasMore:body.hasMore===true};
}
