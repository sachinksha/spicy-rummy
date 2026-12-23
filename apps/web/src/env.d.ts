/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The root package.json version; set in vite.config.ts. */
  readonly APP_VERSION: string;
  /** Short git commit of the build, or 'dev'; set in vite.config.ts. */
  readonly BUILD: string;
  /** The analytics collector; empty turns analytics off. */
  readonly VITE_TELEMETRY_URL?: string;
  /** The website's address, set only in the Android app's build (src/platform.ts). */
  readonly VITE_WEB_ORIGIN?: string;
  /** '1' in Play Store builds: hides the Support link. */
  readonly VITE_HIDE_SUPPORT?: string;
}
