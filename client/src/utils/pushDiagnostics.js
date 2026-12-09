const API=(import.meta.env?.VITE_API_URL||'http://localhost:5000').replace(/\/$/,'');
export async function inspectPush(){
  const state={secure:!!globalThis.isSecureContext,permission:globalThis.Notification?.permission||'unsupported',worker:'unavailable',subscription:false};
  if(!state.secure||!globalThis.navigator?.serviceWorker)return state;
  const reg=await navigator.serviceWorker.getRegistration('/');
  if(!reg)return state;
  const worker=reg.active||reg.waiting||reg.installing;
  state.worker=worker&&new URL(worker.scriptURL).pathname==='/manchat-sw.js'?worker.state:'unexpected worker';
  if(state.worker==='activated'&&reg.pushManager)state.subscription=!!(await reg.pushManager.getSubscription());
  return state;
}
export async function checkPush(token,send=false){
  if(!token)throw Error('Please log in again');
  const state=await inspectPush();
  if(state.permission!=='granted'||state.worker!=='activated'||!state.subscription)throw Error('Enable notifications and wait for the ManChat service worker');
  const reg=await navigator.serviceWorker.getRegistration('/');
  const sub=await reg?.pushManager?.getSubscription();
  if(!sub)throw Error('Subscription missing');
  const r=await fetch(`${API}/api/push/${send?'test':'diagnostics'}`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({endpoint:sub.endpoint}),cache:'no-store'});
  const data=await r.json().catch(()=>({}));
  if(!r.ok||!data.success)throw Error(data.message||'Diagnostics request failed');
  return data.message;
}
