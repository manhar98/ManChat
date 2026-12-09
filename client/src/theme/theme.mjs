export const THEME_KEY = 'manchat.theme.v1';
export const normalizeTheme = value => ['light','dark','system'].includes(value) ? value : 'system';
export const resolveTheme = (value, prefersDark) => normalizeTheme(value) === 'system' ? (prefersDark ? 'dark' : 'light') : normalizeTheme(value);
export function createThemeController(win) {
  const media = win.matchMedia('(prefers-color-scheme: dark)');
  const listeners = new Set();
  let preference;
  try { preference = normalizeTheme(win.localStorage.getItem(THEME_KEY)); } catch { preference = 'system'; }
  let snapshot;
  function apply() {
    const resolved = resolveTheme(preference, media.matches);
    win.document.documentElement.dataset.theme = resolved;
    win.document.documentElement.dataset.themePreference = preference;
    if (snapshot?.preference === preference && snapshot?.resolved === resolved) return;
    snapshot = Object.freeze({preference, resolved});
    listeners.forEach(fn => fn());
  }
  function onStorage(event) { if (event.key === THEME_KEY || event.key === null) { preference = normalizeTheme(event.key === null ? null : event.newValue); apply(); } }
  media.addEventListener('change', apply);
  win.addEventListener('storage', onStorage);
  apply();
  return {getSnapshot: () => snapshot, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }, setTheme(value) { preference = normalizeTheme(value); try { win.localStorage.setItem(THEME_KEY, preference); } catch {} apply(); }, destroy() { media.removeEventListener('change', apply); win.removeEventListener('storage', onStorage); listeners.clear(); }};
}
