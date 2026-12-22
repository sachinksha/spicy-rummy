import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { installAudioUnlock } from './game/sound.ts';
import { installSuitColours } from './game/suitColours.ts';
import '@fontsource-variable/ubuntu-sans/wght.css';
import './styles.css';

// Browsers keep audio suspended until the first click, tap or key press on the page.
installAudioUnlock();
// Four-colour or classic suits, before the first card is drawn.
installSuitColours();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
