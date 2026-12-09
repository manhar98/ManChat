import {pairValid,sendPrivate} from './actualPersonal.mjs';
import {guard} from './actualMedia.mjs';
import {validateRoster,guardGroup,sendGroupText} from './actualGroup.mjs';
export async function destination(source,kind,id,{api,storage=localStorage,fetcher=fetch}={}){
 if(!['personal','group'].includes(kind)||!/^[a-f0-9]{24}$/i.test(id))throw Error('Enter a valid ManChat contact or group ID');
 const token=storage.getItem('token');if(!token)throw Error('Login required');
 const isCurrent=()=>source.isCurrent()&&storage.getItem('token')===token;
 async function refresh(){if(!isCurrent())throw Error('Session changed');const r=await fetcher(api+'/api/matrix-'+(kind==='personal'?'peer':'group')+'/'+encodeURIComponent(id),{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Destination mapping unavailable');return r.json();}
 const raw=await refresh();const data=kind==='personal'?pairValid(raw):validateRoster(raw);const roomId=data.roomId;if(data.own!==source.own||!roomId||roomId===source.id||data.rotationRequired)throw Error('Destination must be a different active mapped room');
 async function checkedRefresh(){const r=await refresh();if(r.roomId!==roomId||r.rotationRequired)throw Error('Destination mapping changed');return r;}
 const ctx={client:source.client,id:roomId,refresh:checkedRefresh,isCurrent,...(kind==='personal'?{pair:data}:{roster:data})};
 return {client:source.client,own:source.own,id:roomId,isCurrent,guard:()=>kind==='personal'?guard(ctx):guardGroup(ctx,true),send:text=>kind==='personal'?sendPrivate({...ctx,text}):sendGroupText(ctx,text)};
}
