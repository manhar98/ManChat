// A browser connectivity hint, not a guarantee that the API is reachable.
function mountOfflineStatus() {
  if (document.getElementById('mc-offline-status')) return;
  const panel = document.createElement('aside');
  panel.id = 'mc-offline-status';
  panel.setAttribute('role', 'status');
  panel.style.cssText = 'position:fixed;bottom:calc(12px + env(safe-area-inset-bottom,0px));left:50%;transform:translateX(-50%);z-index:9999;width:max-content;max-width:calc(100% - 24px);background:#26332f;color:white;padding:10px 14px;border-radius:10px;font:14px system-ui;box-shadow:0 3px 12px #0003;';
  const text = document.createElement('span');
  text.textContent = 'No internet connection. ';
  const retry = document.createElement('button');
  retry.type = 'button'; retry.textContent = 'Try Again';
  retry.style.cssText = 'background:white;color:#075e54;border:0;border-radius:6px;padding:6px 10px;cursor:pointer';
  retry.addEventListener('click', () => { if (navigator.onLine) location.reload(); else text.textContent = 'Still offline. '; });
  panel.append(text, retry); document.body.append(panel);
  const update = () => { panel.hidden = navigator.onLine; if (!navigator.onLine) text.textContent = 'No internet connection. '; };
  window.addEventListener('online', update); window.addEventListener('offline', update); update();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountOfflineStatus, {once:true}); else mountOfflineStatus();
