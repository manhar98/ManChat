import { useState, useSyncExternalStore } from 'react';
import { installStore } from '../utils/pwaInstall.mjs';
import './InstallManChat.css';

export default function InstallManChat() {
  const state = useSyncExternalStore(installStore.subscribe, installStore.getSnapshot);
  const [notice, setNotice] = useState('');
  const [help, setHelp] = useState(false);
  async function install() {
    if (!state.available) { setHelp(v => !v); return; }
    try {
      const result = await installStore.install();
      setNotice(result === 'accepted' ? 'Installation accepted. Check your apps.' : result === 'dismissed' ? 'Installation dismissed. You can use the browser menu later.' : 'Use the browser installation menu.');
    } catch { setNotice('Installation could not start. Try the browser menu.'); }
  }
  return <div className="mc-install-panel">
    <div className="mc-install-brand"><img src="/icons/icon-192.png" alt="" width="36" height="36"/><strong>ManChat App</strong></div>
    <button type="button" disabled={state.installed || state.busy} onClick={install}>{state.installed ? 'App installed / standalone' : state.busy ? 'Installing…' : 'Install ManChat App'}</button>
    {!state.secure && <small>Installation normally requires HTTPS or localhost.</small>}
    {help && !state.installed && <div className="mc-install-help"><strong>Install from your browser</strong><p>Chrome / Edge: open the browser menu and look for Install ManChat, Install page as app, or Add to Home screen.</p><p>iPhone / iPad: open ManChat in Safari, tap Share, then Add to Home Screen (if available).</p><p>If no install option appears, check browser support and whether ManChat is already installed.</p></div>}
    {notice && <small role="status">{notice}</small>}
  </div>;
}
