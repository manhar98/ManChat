// Recovery keys are scoped to one client and one explicit operation.
const contexts=new WeakMap();
export function recoveryClientFactory(create){return options=>{
 let client;
 client=create({...options,cryptoCallbacks:{...options.cryptoCallbacks,getSecretStorageKey:async ({keys})=>{
 const context=contexts.get(client);if(!context)return null;context.guard();
 for(const [id,info] of Object.entries(keys||{})){
 if(info.algorithm!=='m.secret_storage.v1.aes-hmac-sha2'||!info.mac||!info.iv)continue;
 if(await client.secretStorage.checkKey(context.key,info)){context.guard();return [id,context.key];}
 }throw Error('Recovery key does not match secret storage');
 }}});return client;
};}
function ready(client,guard){guard();if(client.getSyncState()!=='SYNCING'||!client.getCrypto())throw Error('Connect and synchronize Matrix device first');return client.getCrypto();}
async function scoped(client,key,guard,fn){if(!(key instanceof Uint8Array)||key.length!==32||contexts.has(client))throw Error('Invalid key or recovery already running');const copy=new Uint8Array(key);contexts.set(client,{key:copy,guard});try{return await fn(copy);}finally{contexts.delete(client);copy.fill(0);}}
export async function prepareBackup(client,guard){const c=ready(client,guard);if(!await c.isCrossSigningReady())throw Error('Use original cross-signed device');if(await client.secretStorage.getDefaultKeyId()||await c.getKeyBackupInfo())throw Error('Existing storage or backup: do not reset');guard();return c.createRecoveryKeyFromPassphrase();}
export async function setupBackup(client,generated,guard){const c=ready(client,guard);if(!await c.isCrossSigningReady()||await client.secretStorage.getDefaultKeyId()||await c.getKeyBackupInfo())throw Error('Existing backup or untrusted device; no reset');return scoped(client,generated.privateKey,guard,async key=>{guard();await c.bootstrapSecretStorage({setupNewSecretStorage:false,createSecretStorageKey:async()=>({keyInfo:generated.keyInfo,encodedPrivateKey:generated.encodedPrivateKey,privateKey:key})});guard();if(await c.getKeyBackupInfo())throw Error('Backup appeared; no reset');guard();await c.resetKeyBackup();guard();return backupStatus(client,guard);});}
export async function backupStatus(client,guard){const c=ready(client,guard);const info=await c.getKeyBackupInfo();const trust=info?await c.isKeyBackupTrusted(info):null;guard();return {storage:!!await client.secretStorage.getDefaultKeyId(),version:info?.version||null,trusted:trust?.trusted===true,active:await c.getActiveSessionBackupVersion()};}
export async function validateRecoveryKey(client,key,guard){
 ready(client,guard);if(!(key instanceof Uint8Array)||key.length!==32)throw Error('Invalid recovery key');
 const id=await client.secretStorage.getDefaultKeyId();guard();if(!id)throw Error('No secret storage');
 const entry=await client.secretStorage.getKey(id);guard();const info=entry?.[1];
 if(entry?.[0]!==id||info?.algorithm!=='m.secret_storage.v1.aes-hmac-sha2'||!info.mac||!info.iv||!await client.secretStorage.checkKey(key,info))throw Error('Recovery key does not match default secret storage');
 guard();return true;
}
export async function restoreBackup(client,key,guard){const c=ready(client,guard);return scoped(client,key,guard,async copy=>{await validateRecoveryKey(client,copy,guard);const id=await client.secretStorage.getDefaultKeyId();if(!id)throw Error('No secret storage');if(!await c.isCrossSigningReady()){if(!await c.userHasCrossSigningKeys(client.getUserId(),true)||!(await c.getCrossSigningStatus()).privateKeysInSecretStorage)throw Error('Existing identity recovery unavailable');guard();await c.bootstrapCrossSigning({setupNewCrossSigning:false,authUploadDeviceSigningKeys:async()=>{throw Error('New identity upload refused during recovery');}});guard();if(!await c.isCrossSigningReady())throw Error('Existing identity recovery failed');}const info=await c.getKeyBackupInfo();if(!info||!(await c.isKeyBackupTrusted(info)).trusted)throw Error('Backup not trusted on this device; verify identity first');guard();await c.loadSessionBackupPrivateKeyFromSecretStorage();guard();const result=await c.restoreKeyBackup();guard();return result;});}
export async function ownDevices(client,guard){const c=ready(client,guard);const {devices}=await client.getDevices();const list=[];for(const d of devices){const v=await c.getDeviceVerificationStatus(client.getUserId(),d.device_id);list.push({id:d.device_id,name:d.display_name||'',verified:!!v?.isVerified()&&!!v.signedByOwner&&!v.blocked,current:d.device_id===client.getDeviceId()});}guard();return list;}
export async function revokeOther(client,id,password,guard){ready(client,guard);if(!id||id===client.getDeviceId()||!password)throw Error('Select another device and enter Matrix password');if(!(await ownDevices(client,guard)).some(d=>d.id===id))throw Error('Unknown device');guard();try{await client.deleteDevice(id);}catch(e){const d=e.data||{};if(e.httpStatus!==401||typeof d.session!=='string'||!d.flows?.some(f=>f.stages?.length===1&&f.stages[0]==='m.login.password'))throw Error('Unsupported device deletion authentication');guard();await client.deleteDevice(id,{type:'m.login.password',identifier:{type:'m.id.user',user:client.getUserId()},password,session:d.session});}guard();}
