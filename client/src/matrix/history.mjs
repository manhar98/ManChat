import {assertRoom,displayEvent,peerFor} from './personalChat.mjs';
export function readHistory(room,user){
 if(!room||room.getMyMembership()!=='join')return [];
 const allowed=new Set([user,peerFor(user)]),seen=new Set(),rows=[];
 for(const event of room.getLiveTimeline().getEvents()){
  if(event.isRedacted?.()||!allowed.has(event.getSender()))continue;
  const m=displayEvent(event);
  if(!m||typeof m.id!=='string'||!m.id.startsWith('$')||seen.has(m.id)||event.status)continue;
  seen.add(m.id);rows.push({...m,locked:event.isDecryptionFailure()||event.getType()==='m.room.encrypted'});
 }
 return rows;
}
export function searchHistory(rows,query){const q=query.trim().normalize('NFC').toLowerCase();return q?rows.filter(r=>!r.locked&&r.text.normalize('NFC').toLowerCase().includes(q)):rows;}
export async function loadOlder(client,id,user){const room=await assertRoom(client,id,user);await client.scrollback(room,30);return readHistory(await assertRoom(client,id,user),user);}
