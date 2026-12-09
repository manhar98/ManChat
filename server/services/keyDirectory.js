const {createPublicKey,createHash}=require('node:crypto');
function normalizeKey(jwk){
 if(!jwk||typeof jwk!=='object'||Array.isArray(jwk)||Object.keys(jwk).sort().join(',')!=='crv,kty,x,y'||jwk.kty!=='EC'||jwk.crv!=='P-256')throw Error('Invalid public key');
 for(const n of ['x','y'])if(typeof jwk[n]!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(jwk[n])||Buffer.from(jwk[n],'base64url').toString('base64url')!==jwk[n])throw Error('Invalid coordinate');
 const key={kty:'EC',crv:'P-256',x:jwk.x,y:jwk.y};
 createPublicKey({key,format:'jwk'});
 const fingerprint=createHash('sha256').update(JSON.stringify({crv:key.crv,kty:key.kty,x:key.x,y:key.y})).digest('base64url');
 return {key,fingerprint};
}
module.exports={normalizeKey};
