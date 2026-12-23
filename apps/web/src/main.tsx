import './oldBrowsers.ts'; // first, before any code that needs it
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { findRoomLink } from './game/online.ts';
import { setUpApp } from './platform.ts';
import { installAudioUnlock } from './game/sound.ts';
import { installCardBack } from './game/cardBack.ts';
import '@fontsource-variable/ubuntu-sans/wght.css';
import './styles.css';

// Browsers keep audio suspended until the first click, tap or key press on the page.
installAudioUnlock();
// The chosen card-back design, before the first card is drawn.
installCardBack();

// The Android app, opened by a room link: go to that room (a game against bots is saved as it is played).
void setUpApp((url) => {
  const code = findRoomLink(url);
  if (!code) return;
  history.pushState(null, '', `/r/${code}`);
  dispatchEvent(new PopStateEvent('popstate'));
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
