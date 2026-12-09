export function watchPwaUpdate({registration, serviceWorker, onAvailable, reload}) {
  let requested = false, reloaded = false, waiting = null;
  const observed = new Map();
  const offer = () => {
    if (registration.waiting && serviceWorker.controller) {
      waiting = registration.waiting;
      onAvailable(() => {
        if (requested || registration.waiting !== waiting) return false;
        requested = true;
        try { waiting.postMessage({type:'MANCHAT_ACTIVATE_UPDATE'}); return true; }
        catch { requested = false; return false; }
      });
    }
  };
  const observe = () => {
    const worker = registration.installing;
    if (!worker || observed.has(worker)) return;
    const change = () => { if (worker.state === 'installed') offer(); };
    observed.set(worker, change);
    worker.addEventListener('statechange', change);
    change();
  };
  const controllerChange = () => {
    if (requested && !reloaded) { reloaded = true; reload(); }
  };
  registration.addEventListener('updatefound', observe);
  serviceWorker.addEventListener('controllerchange', controllerChange);
  observe(); offer();
  return () => {
    registration.removeEventListener('updatefound', observe);
    serviceWorker.removeEventListener('controllerchange', controllerChange);
    for (const [worker, change] of observed) worker.removeEventListener('statechange', change);
  };
}
