import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/workbench.css';
import { App } from './App.js';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root mount element #root not found in index.html');
}

createRoot(container).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
