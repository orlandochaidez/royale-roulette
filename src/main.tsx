import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

// Block page-level pinch zoom / double-tap zoom on iOS (the table has its own zoom).
document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false } as any);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
