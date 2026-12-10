import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { unlockAudio } from './game/sound.ts';
import './styles.css';

// Browsers keep audio suspended until the first click or key press on the page.
for (const type of ['pointerdown', 'keydown'] as const) addEventListener(type, unlockAudio, { once: true, capture: true });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
