import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Router } from 'wouter';
import { App } from './App';
import { AppUpdateProvider } from './lib/appUpdate';
import { applyStoredTransparency } from './lib/transparency';
import { aroundNav } from './lib/transition';
import './styles.css';

applyStoredTransparency();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppUpdateProvider>
      <Router aroundNav={aroundNav}>
        <App />
      </Router>
    </AppUpdateProvider>
  </StrictMode>,
);
