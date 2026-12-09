let pending;
export function registerPushWorker() {
  if (!globalThis.isSecureContext || !globalThis.navigator?.serviceWorker) return Promise.resolve(null);
  if (!pending) {
    pending = (async () => {
      const existing = await navigator.serviceWorker.getRegistration('/');
      const worker = existing?.active || existing?.waiting || existing?.installing;
      const expected = new URL('/manchat-sw.js', location.origin).href;
      if (worker && worker.scriptURL !== expected) throw new Error('Another service worker already owns this scope; merge manually.');
      return navigator.serviceWorker.register('/manchat-sw.js', {scope:'/'});
    })().catch(error => { pending = undefined; throw error; });
  }
  return pending;
}
