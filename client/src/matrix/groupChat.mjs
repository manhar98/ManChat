import {ALGORITHM,displayEvent} from './personalChat.mjs';
export const USERS=['alice','bob','charlie'].map(u=>`@${u}:manchat.test`);
export const OWNER=USERS[0];
export async function createGroup(client,includeCharlie=true){
 if(client.getUserId()!==OWNER)throw Error('Alice only');
 return client.createRoom({name:'ManChat group lab',visibility:'private',preset:'private_chat',creation_content:{'m.federate':false},invite:includeCharlie?USERS.slice(1):[USERS[1]],initial_state:[{type:'m.room.encryption',state_key:'',content:{algorithm:ALGORITHM}},{type:'m.room.history_visibility',state_key:'',content:{history_visibility:'joined'}}]});
}
export async function assertGroup(client,id,user,includeCharlie=true){
 const expected=includeCharlie?USERS:USERS.slice(0,2),room=client.getRoom(id),crypto=client.getCrypto();
 if(user!==client.getUserId()||!expected.includes(user)||client.getSyncState()!=='SYNCING'||!room||room.getMyMembership()!=='join'||!crypto)throw Error('Group not ready');
 const state=room.currentState;
 const content=(type)=>state.getStateEvents(type,'')?.getContent();
 if(content('m.room.encryption')?.algorithm!==ALGORITHM||content('m.room.history_visibility')?.history_visibility!=='joined'||content('m.room.join_rules')?.join_rule!=='invite'||!await crypto.isEncryptionEnabledInRoom(id))throw Error('Unsafe room');
 const members=await client.getJoinedRoomMembers(id);
 const matches=ids=>ids.length===expected.length&&expected.every(u=>ids.includes(u));
 if(!matches(Object.keys(members.joined||{}))||!matches(room.getJoinedMembers().map(m=>m.userId))||room.getMembersWithMembership('invite').length)throw Error('Wait for exact roster and sync');
 return room;
}
export async function sendGroupContent(client,id,user,includeCharlie,content){
 await assertGroup(client,id,user,includeCharlie);
 // Lab-only explicit session discard before each send. SDK normally manages rotation.
 await client.getCrypto().forceDiscardSession(id);
 await assertGroup(client,id,user,includeCharlie);
 const result=await client.sendEvent(id,'m.room.message',content);
 const raw=await client.fetchRoomEvent(id,result.event_id);
 if(raw.type!=='m.room.encrypted'||typeof raw.content?.ciphertext!=='string'||'body' in raw.content||'file' in raw.content)throw Error('Wire inspection failed; stop sending');
 return result.event_id;
}
export async function sendGroupText(client,id,user,includeCharlie,text){
 if(typeof text!=='string'||!text.trim()||text.length>4000)throw Error('Invalid text');
 return sendGroupContent(client,id,user,includeCharlie,{msgtype:'m.text',body:text});
}
export async function removeCharlie(client,id){
 if(client.getUserId()!==OWNER)throw Error('Alice only');
 await assertGroup(client,id,OWNER,true);
 await client.kick(id,USERS[2],'Group lab removal test');
}
export function groupHistory(room){
 if(!room||room.getMyMembership()!=='join')return [];
 const seen=new Set();return room.getLiveTimeline().getEvents().flatMap(e=>{const id=e.getId();if(typeof id!=='string'||!id.startsWith('$')||seen.has(id)||e.status||e.isRedacted?.()||!USERS.includes(e.getSender()))return [];const row=displayEvent(e);if(!row)return [];seen.add(id);return [row];});
}
