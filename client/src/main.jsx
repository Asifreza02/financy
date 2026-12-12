import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.jsx';
import './index.css';
import { registerVitePreloadRecovery } from './utils/lazyWithRetry.js';

registerVitePreloadRecovery();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);

