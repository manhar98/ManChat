import { createThemeController } from './theme.mjs';
import './theme.css';
export const themeController = createThemeController(window);
if (import.meta.hot) import.meta.hot.dispose(() => themeController.destroy());
