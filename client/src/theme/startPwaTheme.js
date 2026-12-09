import { themeController } from './startTheme.js';
import { bindThemeColor } from './pwaTheme.mjs';
import './pwaTheme.css';
const unsubscribe = bindThemeColor(themeController, document);
if (import.meta.hot) import.meta.hot.dispose(unsubscribe);
