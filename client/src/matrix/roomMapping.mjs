export async function bindRoom(api,path,roomId,token){
 if(!token||!roomId)throw Error('Missing room or login');
 const res=await fetch(api+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({roomId}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw Error('Room mapping failed; reopen existing mapping before trying again');
 const data=await res.json();if(data.roomId!==roomId)throw Error('Room mapping mismatch');return data;
}
