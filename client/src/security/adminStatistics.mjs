export async function fetchStatistics({api,accountId,signal,fetcher=globalThis.fetch,storage=globalThis.localStorage}) {
 const token=storage.getItem('token');
 if(!token||!accountId) throw Error('Please sign in again.');
 const response=await fetcher(`${api}/api/admin/statistics`,{headers:{Authorization:`Bearer ${token}`},cache:'no-store',signal});
 if(!response.ok) throw Error(response.status===403?'Admin access denied.':response.status===401?'Please sign in again.':'Statistics unavailable.');
 const data=await response.json();
 if(signal?.aborted||storage.getItem('token')!==token||data.success!==true||data.accountId!==String(accountId)) throw Error('Session changed.');
 const s=data.statistics;
 const fields=['users','online','offline','blocked','groups','personalMessages','groupMessages','totalMessages','todayRegistrations'];
 if(!s||!fields.every(k=>Number.isSafeInteger(s[k])&&s[k]>=0)||!Array.isArray(s.growth)||s.growth.length!==30||!s.growth.every(r=>typeof r.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)&&Number.isSafeInteger(r.count)&&r.count>=0)||!Number.isFinite(Date.parse(s.asOf))) throw Error('Invalid statistics response.');
 return Object.fromEntries([...fields,'growth','asOf'].map(k=>[k,s[k]]));
}
