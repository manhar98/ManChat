import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import './theme/startTheme.js';
import './theme/dashboardTheme.css';
import './theme/chatTheme.css';
import './theme/profileTheme.css';
import './theme/callingTheme.css';
import './theme/startPwaTheme.js';

import { registerPushWorker } from './utils/registerPushWorker.js'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// ManChat Push Notification Service Worker
registerPushWorker().catch(error => {
  console.warn('ManChat service worker:', error.message)
})

import './styles/pwaLayout.css';
import './utils/offlineStatus.js';
import { startPwaUpdate } from './utils/startPwaUpdate.js';
startPwaUpdate();
