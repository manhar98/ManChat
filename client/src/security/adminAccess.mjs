export async function verifyAdmin({accountId, api, signal, fetcher=globalThis.fetch, storage=globalThis.localStorage}) {
  const token=storage.getItem('token');
  if (!token || !accountId) throw Error('Please sign in again.');
  const response=await fetcher(`${api}/api/admin/me`,{headers:{Authorization:`Bearer ${token}`},cache:'no-store',signal});
  if(response.status===403) throw Error('Admin access denied.');
  if(response.status===401) throw Error('Please sign in again.');
  if(!response.ok) throw Error('Admin service unavailable.');
  const data=await response.json();
  if(signal?.aborted || storage.getItem('token')!==token || data.success!==true || data.role!=='admin' || data.accountId!==String(accountId)) throw Error('Admin access could not be verified.');
  return true;
}
