export const ALGORITHM='m.megolm.v1.aes-sha2';
export function peerFor(user){if(user==='@alice:manchat.test')return '@bob:manchat.test';if(user==='@bob:manchat.test')return '@alice:manchat.test';throw Error('Test accounts only');}
export async function createPrivateRoom(client,user){return client.createRoom({visibility:'private',preset:'private_chat',is_direct:true,invite:[peerFor(user)],creation_content:{'m.federate':false},initial_state:[{type:'m.room.encryption',state_key:'',content:{algorithm:ALGORITHM}},{type:'m.room.history_visibility',state_key:'',content:{history_visibility:'joined'}}]});}
export async function assertRoom(client,roomId,user){
 const peer=peerFor(user),room=client.getRoom(roomId),crypto=client.getCrypto();
 if(client.getSyncState()!=='SYNCING' || !room || !crypto || room.getMyMembership()!=='join')throw Error('Wait for room synchronization');
 const state=room.currentState.getStateEvents('m.room.encryption','');
 if(state?.getContent()?.algorithm!==ALGORITHM || !await crypto.isEncryptionEnabledInRoom(roomId))throw Error('Encryption not ready');
 const members=await client.getJoinedRoomMembers(roomId);
 const ids=Object.keys(members.joined||{}).sort();
 if(ids.length!==2||!ids.includes(user)||!ids.includes(peer))throw Error('Both test accounts must join, no extra members');
 return room;
}
export async function sendText(client,roomId,user,text){
 if(typeof text!=='string'||!text.trim()||text.length>4000)throw Error('Enter 1–4000 characters');
 await assertRoom(client,roomId,user);
 // SDK handles Megolm encryption. No alternate/plaintext retry path.
 const result=await client.sendEvent(roomId,'m.room.message',{msgtype:'m.text',body:text});
 const raw=await client.fetchRoomEvent(roomId,result.event_id);
 if(raw.type!=='m.room.encrypted'||typeof raw.content?.ciphertext!=='string'||'body' in raw.content)throw Error('Wire inspection failed; stop using room');
 return {eventId:result.event_id,ciphertextLength:raw.content.ciphertext.length};
}
export function displayEvent(event){
 if(event.getWireType()!=='m.room.encrypted')return null;
 if(event.isDecryptionFailure()||event.getType()==='m.room.encrypted')return {id:event.getId(),sender:event.getSender(),text:'[Encrypted — waiting for keys]'};
 if(event.getType()!=='m.room.message'||event.getContent().msgtype!=='m.text')return null;
 return {id:event.getId(),sender:event.getSender(),text:typeof event.getContent().body==='string'?event.getContent().body:'[Invalid message]'};
}
