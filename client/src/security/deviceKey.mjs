// E2EE Step 1: local Web Crypto / IndexedDB readiness ONLY.
// This diagnostic key is NOT a messaging protocol identity or encryption key.
const DB_NAME = 'manchat-crypto-readiness-v1';
const STORE = 'deviceKeys';
const ALGORITHM = {name:'ECDSA', namedCurve:'P-256'};
const SIGN = {name:'ECDSA', hash:'SHA-256'};
export function accountKey(id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{24}$/i.test(id)) throw new Error('Valid account required');
  return id.toLowerCase();
}
export function openKeyStore(indexedDB) {
  if (!indexedDB) return Promise.reject(new Error('IndexedDB unavailable'));
  return new Promise((resolve,reject) => {
    const request = indexedDB.open(DB_NAME,1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => reject(new Error('Cannot open local key store'));
    request.onblocked = () => { blocked = true; reject(new Error('Close other ManChat tabs and retry')); };
    request.onsuccess = () => {
      const db=request.result;
      if(blocked){db.close();return;}
      db.onversionchange=()=>db.close();
      resolve({
        get(id) { return transaction('readonly',store=>store.get(id)); },
        add(id,value) { return transaction('readwrite',store=>store.add(value,id)); },
        close() {db.close();}
      });
      function transaction(mode, action){
        return new Promise((ok,fail)=>{
          const tx=db.transaction(STORE,mode);
          const req=action(tx.objectStore(STORE));
          tx.oncomplete=()=>ok(req.result);
          tx.onabort=()=>fail(req.error||tx.error||new Error('Local key transaction failed'));
          tx.onerror=()=>{};
        });
      }
    };
  });
}
export async function checkDeviceKey({accountId,crypto,store}) {
  const id=accountKey(accountId);
  if(!crypto?.subtle||!crypto?.getRandomValues) throw new Error('Web Crypto unavailable; use HTTPS or localhost');
  let pair=await store.get(id);
  if(!pair){
    const candidate=await crypto.subtle.generateKey(ALGORITHM,false,['sign','verify']);
    try{await store.add(id,candidate);}catch(e){if(e?.name!=='ConstraintError')throw e;}
    // Read the persisted winner even when another browser tab created it first.
    pair=await store.get(id);
  }
  if(pair?.privateKey?.type!=='private'||pair.privateKey.extractable!==false||pair.privateKey.algorithm?.name!=='ECDSA'||pair.privateKey.algorithm?.namedCurve!=='P-256'||pair?.publicKey?.type!=='public')throw new Error('Local diagnostic key is invalid; no automatic reset performed');
  const challenge=crypto.getRandomValues(new Uint8Array(32));
  const signature=await crypto.subtle.sign(SIGN,pair.privateKey,challenge);
  if(!await crypto.subtle.verify(SIGN,pair.publicKey,signature,challenge))throw new Error('Local key verification failed');
  return {ready:true};
}
export async function checkLocalDevice(accountId, environment=globalThis){
  if(!environment.isSecureContext)throw new Error('Use HTTPS or localhost');
  accountKey(accountId);
  const store=await openKeyStore(environment.indexedDB);
  try{return await checkDeviceKey({accountId,crypto:environment.crypto,store});}finally{store.close();}
}
