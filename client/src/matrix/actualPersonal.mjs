export const ALG='m.megolm.v1.aes-sha2';
export function pairValid(p){if(!p||p.own===p.peer||![p.own,p.peer].every(x=>typeof x==='string'&&/^@[^:\s]+:manchat\.test$/.test(x)))throw Error('Invalid linked accounts');return p;}
export function roomOptions(p){pairValid(p);return {visibility:'private',preset:'private_chat',is_direct:true,invite:[p.peer],creation_content:{'m.federate':false},initial_state:[{type:'m.room.encryption',state_key:'',content:{algorithm:ALG}},{type:'m.room.history_visibility',state_key:'',content:{history_visibility:'joined'}}]};}
export function checkClient(c,p){pairValid(p);if(c.getUserId()!==p.own||c.getSyncState()!=='SYNCING'||!c.getCrypto())throw Error('Connect and synchronize linked Matrix device first');}
export async function checkRoom(c,id,p){checkClient(c,p);const r=c.getRoom(id);if(!r||r.getMyMembership()!=='join')throw Error('Join the room and wait for sync');const state=(t)=>r.currentState.getStateEvents(t,'')?.getContent();if(state('m.room.encryption')?.algorithm!==ALG||state('m.room.history_visibility')?.history_visibility!=='joined'||state('m.room.join_rules')?.join_rule!=='invite'||!await c.getCrypto().isEncryptionEnabledInRoom(id))throw Error('Unsafe room configuration');const ids=Object.keys((await c.getJoinedRoomMembers(id)).joined||{});if(ids.length!==2||!ids.includes(p.own)||!ids.includes(p.peer)||r.currentState.getMembers().some(m=>m.membership==='invite'))throw Error('Exactly two joined members and no pending invites required');return r;}
export async function trusted(c,p){
 pairValid(p);
 const crypto=c.getCrypto();
 if(!crypto||c.getUserId()!==p.own||c.getSyncState()!=='SYNCING')throw Error('Crypto session unavailable');
 const users=[p.own,p.peer];
 async function identity(u){const s=await crypto.getUserVerificationStatus(u);if(!s?.isVerified()||s.needsUserApproval)throw Error('Verified cross-signing identities required; verify changed identity using SAS');}
 async function snapshot(){
  const result=[];
  for(const u of users){
   await identity(u);
   const ds=(await crypto.getUserDeviceInfo([u],true)).get(u);
   if(!ds?.size)throw Error('No known devices');
   for(const [id,d] of ds){
    const v=await crypto.getDeviceVerificationStatus(u,id);
    if(v?.isVerified()!==true||v.signedByOwner!==true||v.blocked)throw Error('All known devices must be verified and cross-signed');
    result.push(JSON.stringify([u,id,d.getFingerprint?.()??null]));
   }
   await identity(u);
  }
  if(c.getSyncState()!=='SYNCING'||c.getUserId()!==p.own)throw Error('Crypto session unavailable');
  return result.sort().join('\n');
 }
 const before=await snapshot();
 if(before!==await snapshot())throw Error('Device list or key changed; verify devices again');
}
export async function sendPrivate({client,id,pair,text,refresh}){if(typeof text!=='string'||!text.trim()||text.length>4000)throw Error('Enter 1–4000 characters');await checkRoom(client,id,pair);await trusted(client,pair);const latest=pairValid(await refresh());if(latest.own!==pair.own||latest.peer!==pair.peer)throw Error('Account mapping changed');await checkRoom(client,id,pair);await trusted(client,pair);const result=await client.sendEvent(id,'m.room.message',{msgtype:'m.text',body:text});const raw=await client.fetchRoomEvent(id,result.event_id);if(raw.type!=='m.room.encrypted'||typeof raw.content?.ciphertext!=='string'||'body' in raw.content)throw Error('Wire inspection failed; do not resend');return result.event_id;}
export function visible(e,p){if(![p.own,p.peer].includes(e.getSender())||e.getWireType()!=='m.room.encrypted'||e.isRedacted?.()||e.status)return null;const id=e.getId();if(!id)return null;if(e.isDecryptionFailure()||e.getType()==='m.room.encrypted')return {id,text:'[Waiting for keys]',sender:e.getSender()};const v=e.getContent();return e.getType()==='m.room.message'&&v.msgtype==='m.text'&&typeof v.body==='string'?{id,text:v.body,sender:e.getSender()}:null;}
