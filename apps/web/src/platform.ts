// Where the game is running: the website, or the Android app (Capacitor).
//
// The app is the same web build in a WebView, but its page address is https://localhost.
// Anything that needs the real website (the game server, room links, the privacy page) uses
// VITE_WEB_ORIGIN, set in .env.android.

export const WEB_ORIGIN: string = import.meta.env.VITE_WEB_ORIGIN ?? '';

/** True in the Android app's build. */
export const IS_APP = WEB_ORIGIN !== '';

/** Whether this is a browser on Android, where the app may be installed too. */
export const canOpenApp = (): boolean => !IS_APP && /Android/i.test(navigator.userAgent);

/** Whether the device has a share menu. Android's WebView has no navigator.share, so the app uses a plugin. */
export const canShare = (): boolean => IS_APP || typeof navigator.share === 'function';

/** Opens the share menu. Never rejects: closing the menu counts as an error, and needs no handling. */
export async function share(data: { title: string; url: string }): Promise<void> {
  try {
    if (IS_APP) await (await import('@capacitor/share')).Share.share(data);
    else await navigator.share(data);
  } catch {
    // Closed without sharing.
  }
}

/** The Android app's id, and the scheme of the links it opens (see AndroidManifest.xml). */
const APP_ID = 'com.sachinkiranshah.spicyrummy';

/**
 * An address that makes an Android browser open this room in the app, which receives
 * "com.sachinkiranshah.spicyrummy://join?room=K7QX". Naming the package means no other app can
 * take it. Without the app, the browser stays on the fallback page.
 */
export const appLink = (code: string, fallback: string): string =>
  `intent://join?room=${code}#Intent;scheme=${APP_ID};package=${APP_ID};S.browser_fallback_url=${encodeURIComponent(fallback)};end`;

/**
 * Android's Back: closes the open dialog the same way Esc does. Returns false when there was
 * nothing it could close (the deal result stays until a button is pressed).
 */
export function closeTopDialog(doc: Document = document): boolean {
  if (!doc.querySelector('[aria-modal="true"]:not([data-stays])')) return false;
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  return true;
}

/** Sets up what only the Android app needs. Does nothing on the website. `onLink` gets each link that opens the app. */
export async function setUpApp(onLink: (url: string) => void): Promise<void> {
  if (!IS_APP) return;
  const { App } = await import('@capacitor/app');
  // With nothing to close, Back puts the app in the background: an online seat stays connected for
  // a while (and the start screen offers it again), and a game against bots is saved after every move.
  await App.addListener('backButton', () => {
    if (!closeTopDialog()) void App.minimizeApp();
  });
  await App.addListener('appUrlOpen', ({ url }) => onLink(url));
}
