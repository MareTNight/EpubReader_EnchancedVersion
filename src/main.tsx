import React from 'react';
import ReactDOM from 'react-dom/client';
import { initPlatformBridge } from './platform/apiBridge';
import App from './App';
import './styles/app.css';
import './styles/mobile.css';

// Initialize Android/Web offline IndexedDB + Web Worker bridge if not running inside Electron
initPlatformBridge();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
