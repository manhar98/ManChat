export function syncThemeColor(doc, resolved) {
  let meta = doc.querySelector('meta[name="theme-color"]');
  if (!meta) { meta = doc.createElement('meta'); meta.name = 'theme-color'; doc.head.append(meta); }
  meta.content = resolved === 'dark' ? '#202c33' : '#075e54';
}
export function bindThemeColor(controller, doc) {
  const apply = () => syncThemeColor(doc, controller.getSnapshot().resolved);
  apply();
  return controller.subscribe(apply);
}
