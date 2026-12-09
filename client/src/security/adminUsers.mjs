export async function adminUsersRequest({api,accountId,path='',method='GET',body,signal,fetcher=globalThis.fetch,storage=globalThis.localStorage}){
 const token=storage.getItem('token');if(!token||!accountId)throw Error('Please sign in again.');
 const response=await fetcher(`${api}/api/admin/users${path}`,{method,headers:{Authorization:`Bearer ${token}`,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store',signal});
 if(!response.ok)throw Error(response.status===403?'Access denied or protected account.':response.status===401?'Please sign in again.':'Request failed; refresh before retrying.');
 const data=await response.json();if(signal?.aborted||storage.getItem('token')!==token||data.success!==true||data.accountId!==String(accountId))throw Error('Session changed.');return data;
}
