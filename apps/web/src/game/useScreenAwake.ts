import { useEffect } from 'react';

/** With no touch or key for this long, the screen may sleep again: a forgotten phone shouldn't run flat. */
export const IDLE_MS = 10 * 60_000;

/**
 * Keeps the screen on while `active`. A phone that sleeps drops its connection, and a sleeping
 * player keeps the table waiting. The browser lets go by itself whenever the page is hidden,
 * so ask again when it is back. Does nothing where it isn't supported or is refused (low battery).
 */
export function useScreenAwake(active: boolean): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let stopped = false;
    let asking = false;
    let lock: WakeLockSentinel | null = null;
    let idle: ReturnType<typeof setTimeout> | undefined;

    const letGo = () => {
      void lock?.release().catch(() => {});
      lock = null;
    };
    const hold = async () => {
      clearTimeout(idle);
      idle = setTimeout(letGo, IDLE_MS);
      if (asking || (lock && !lock.released) || document.visibilityState !== 'visible') return;
      asking = true;
      try {
        lock = await navigator.wakeLock.request('screen');
        if (stopped) letGo();
      } catch {
        // Refused; the next touch asks again.
      } finally {
        asking = false;
      }
    };
    const onTouch = () => void hold();

    void hold();
    document.addEventListener('visibilitychange', onTouch);
    window.addEventListener('pointerdown', onTouch);
    window.addEventListener('keydown', onTouch);
    return () => {
      stopped = true;
      clearTimeout(idle);
      document.removeEventListener('visibilitychange', onTouch);
      window.removeEventListener('pointerdown', onTouch);
      window.removeEventListener('keydown', onTouch);
      letGo();
    };
  }, [active]);
}
