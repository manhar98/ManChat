import {accountKey,openKeyStore} from './deviceKey.mjs';
// Experimental directory candidate only. Not a messaging protocol identity.
export async function getDirectoryPublicKey({accountId,crypto,store}){
 const id='directory-v1:'+accountKey(accountId);
 let pair=await store.get(id);
 if(!pair){const candidate=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveBits']);try{await store.add(id,candidate);}catch(e){if(e.name!=='ConstraintError')throw e;}pair=await store.get(id);}
 if(pair?.privateKey?.type!=='private'||pair.privateKey.extractable!==false||pair.privateKey.algorithm.name!=='ECDH'||pair.privateKey.algorithm.namedCurve!=='P-256'||pair.publicKey?.type!=='public')throw Error('Invalid local key');
 const {kty,crv,x,y}=await crypto.subtle.exportKey('jwk',pair.publicKey);
 return {kty,crv,x,y};
}
export async function registerDirectoryKey(accountId,api,environment=globalThis){
 if(!environment.isSecureContext)throw Error('Use HTTPS or localhost');
 const token=environment.localStorage.getItem('token');if(!token)throw Error('Please log in');
 const store=await openKeyStore(environment.indexedDB);let key;
 try{key=await getDirectoryPublicKey({accountId,crypto:environment.crypto,store});}finally{store.close();}
 if(environment.localStorage.getItem('token')!==token)throw Error('Account changed; retry');
 const response=await environment.fetch(`${api}/api/keys/me`,{method:'PUT',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({accountId:accountKey(accountId),key}),cache:'no-store'});
 const data=await response.json();if(!response.ok||!data.success)throw Error(data.message||'Registration failed');
 if(['kty','crv','x','y'].some(n=>data.key?.[n]!==key[n]))throw Error('Server returned a different key');
 return data.fingerprint;
}
