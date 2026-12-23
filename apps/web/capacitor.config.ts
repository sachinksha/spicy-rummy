import type { CapacitorConfig } from '@capacitor/cli';

// The Android app: the web build in a WebView, served from https://localhost inside the app.
const config: CapacitorConfig = {
  // Permanent once published on Google Play.
  appId: 'com.sachinkiranshah.spicyrummy',
  appName: 'Spicy Rummy',
  webDir: 'dist-android',
  // The table is always dark green, so it needs light status bar icons even on a phone in light mode.
  plugins: { SystemBars: { style: 'DARK' } },
};

export default config;
