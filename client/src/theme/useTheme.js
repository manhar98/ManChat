import { useSyncExternalStore } from 'react';
import { themeController } from './startTheme.js';
export function useTheme() {
  const snapshot = useSyncExternalStore(themeController.subscribe, themeController.getSnapshot);
  return { ...snapshot, setTheme: themeController.setTheme };
}
