import { registerPushWorker } from './registerPushWorker.js';
import { watchPwaUpdate } from './pwaUpdate.mjs';
import './pwaUpdate.css';
let started = false;
export async function startPwaUpdate() {
  if (started || !navigator.serviceWorker) return;
  started = true;
  try {
    const registration = await registerPushWorker();
    if (!registration) return;
    let banner;
    watchPwaUpdate({registration, serviceWorker:navigator.serviceWorker,
      reload:()=>location.reload(), onAvailable: activate => {
        if (banner) banner.remove();
        banner = document.createElement('aside');
        banner.className='mc-update-banner'; banner.setAttribute('role','status');
        const text=document.createElement('span'); text.textContent='ManChat update available';
        const update=document.createElement('button'); update.textContent='Update now';
        const later=document.createElement('button'); later.textContent='Later';
        later.onclick=()=>banner.remove();
        update.onclick=()=>{
          if (!window.confirm('Update now? Finish active calls and save unsent messages first. The app will reload.')) return;
          if(activate()){update.disabled=true; later.disabled=true; text.textContent='Updating…';}
          else text.textContent='Update unavailable. Reopen ManChat to try again.';
        };
        banner.append(text,update,later); document.body.append(banner);
      }});
    const check=()=>{if(navigator.onLine) registration.update().catch(()=>{});};
    window.addEventListener('online',check);
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')check();});
    check();
  } catch(error) { started=false; console.warn('ManChat update check:',error.message); }
}
