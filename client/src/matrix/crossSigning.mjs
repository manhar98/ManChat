export async function bootstrapIdentity(client,password,guard=()=>{}) {
 guard(); const crypto=client.getCrypto(); const user=client.getUserId();
 if(client.getSyncState()!=='SYNCING'||!crypto||!password)throw Error('Connected device and Matrix password required');
 if(await crypto.userHasCrossSigningKeys(user,true))throw Error('Existing cross-signing identity: do not reset. Use original trusted device or official recovery.');
 guard();
 await crypto.bootstrapCrossSigning({setupNewCrossSigning:false,authUploadDeviceSigningKeys:async makeRequest=>{
  guard();try{return await makeRequest(null);}catch(e){const data=e.data||{};if(e.httpStatus!==401||typeof data.session!=='string'||!data.flows?.some(f=>f.stages?.length===1&&f.stages[0]==='m.login.password'))throw Error('Unsupported authentication challenge');guard();return makeRequest({type:'m.login.password',identifier:{type:'m.id.user',user},password,session:data.session});}
 }});
 guard();return crypto.isCrossSigningReady();
}
export function matchesRequest(r,pair,room){return !!r&&r.otherUserId===pair?.peer&&r.roomId===room&&!!room&&!r.isSelfVerification;}
export function sasText(sas){if(sas?.emoji?.length===7)return sas.emoji.map(([symbol,label])=>`${symbol} ${label}`).join(' | ');if(sas?.decimal?.length===3)return sas.decimal.join(' – ');throw Error('No supported comparison code');}
