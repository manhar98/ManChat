import {checkRoom, pairValid, visible} from './actualPersonal.mjs';
export function historyRows(room,pair){
 pairValid(pair);const rows=new Map();
 for(const event of room.getLiveTimeline().getEvents()){
  if(event.getRoomId?.()!==room.roomId)continue;
  const id=event.getId();if(!id)continue;
  const row=visible(event,pair);
  if(row)rows.set(id,{...row,locked:event.isDecryptionFailure()||event.getType()==='m.room.encrypted',ts:event.getTs?.()||0});
  else if(event.isRedacted?.())rows.delete(id);
 }
 return [...rows.values()];
}
export function searchHistory(rows,query){const q=String(query??'').trim().normalize('NFC').toLocaleLowerCase();return q?rows.filter(r=>!r.locked&&r.text.normalize('NFC').toLocaleLowerCase().includes(q)):rows;}
export async function loadOlder({client,id,pair,refresh,isCurrent=()=>true,validate=checkRoom}){
 const guard=async()=>{if(!isCurrent())throw Error('Chat changed');const p=pairValid(await refresh());if(p.own!==pair.own||p.peer!==pair.peer||!isCurrent())throw Error('Account or chat changed');return validate(client,id,pair);};
 const r=await guard();if(!isCurrent())throw Error('Chat changed');
 if(r.oldState?.paginationToken===null)return {rows:historyRows(r,pair),end:true};
 await client.scrollback(r,30);const current=await guard();if(!isCurrent())throw Error('Chat changed');
 return {rows:historyRows(current,pair),end:current.oldState?.paginationToken===null};
}
