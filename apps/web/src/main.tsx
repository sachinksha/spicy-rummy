import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { installAudioUnlock } from './game/sound.ts';
import { installCardBack } from './game/cardBack.ts';
import '@fontsource-variable/ubuntu-sans/wght.css';
import './styles.css';

// Browsers keep audio suspended until the first click, tap or key press on the page.
installAudioUnlock();
// The chosen card-back design, before the first card is drawn.
installCardBack();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
