import { afterEach, describe, expect, it, vi } from 'vitest';
import { appLink, closeTopDialog } from './platform.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('closeTopDialog (Android Back)', () => {
  it('closes an open dialog the way Esc does', () => {
    document.body.innerHTML = '<div role="dialog" aria-modal="true"></div>';
    const onKey = vi.fn<(e: KeyboardEvent) => void>();
    window.addEventListener('keydown', onKey);
    expect(closeTopDialog()).toBe(true);
    window.removeEventListener('keydown', onKey);
    expect(onKey.mock.calls[0]![0].key).toBe('Escape');
  });

  it('has nothing to close on the table, or at the deal result', () => {
    expect(closeTopDialog()).toBe(false);
    document.body.innerHTML = '<div role="dialog" aria-modal="true" data-stays></div>';
    expect(closeTopDialog()).toBe(false);
  });
});

it('hands a room to the app, with this page as the fallback', () => {
  expect(appLink('K7QX', 'https://x.test/r/K7QX')).toBe(
    'intent://join?room=K7QX#Intent;scheme=com.sachinkiranshah.spicyrummy;package=com.sachinkiranshah.spicyrummy;S.browser_fallback_url=https%3A%2F%2Fx.test%2Fr%2FK7QX;end',
  );
});
