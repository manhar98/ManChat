export function createInstallStore(win) {
  let prompt = null, busy = false, installed = false;
  const listeners = new Set();
  const media = win.matchMedia('(display-mode: standalone)');
  const standalone = () => media.matches || win.navigator.standalone === true;
  let state;
  const refresh = () => {
    state = { installed: installed || standalone(), available: !!prompt, busy, secure: win.isSecureContext };
    listeners.forEach(fn => fn());
  };
  win.addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; refresh(); });
  win.addEventListener('appinstalled', () => { installed = true; prompt = null; refresh(); });
  media.addEventListener?.('change', refresh);
  refresh();
  return {
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    getSnapshot: () => state,
    async install() {
      if (!prompt || busy || state.installed) return 'unavailable';
      const event = prompt; prompt = null; busy = true; refresh();
      try { await event.prompt(); return (await event.userChoice).outcome; }
      finally { busy = false; refresh(); }
    }
  };
}
// Capture the event at module load, even while the settings dialog is closed.
export const installStore = typeof window !== 'undefined' ? createInstallStore(window) : null;
