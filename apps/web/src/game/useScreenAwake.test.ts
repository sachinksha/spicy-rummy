import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IDLE_MS, useScreenAwake } from './useScreenAwake.ts';

const locks: { released: boolean; release: () => Promise<void> }[] = [];
const held = () => locks.filter((l) => !l.released).length;
const settle = () => act(async () => { await Promise.resolve() });

beforeEach(() => {
  vi.useFakeTimers();
  locks.length = 0;
  const request = async () => {
    const lock = { released: false, release: async () => { lock.released = true } };
    locks.push(lock);
    return lock;
  }
  Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, 'wakeLock');
  vi.useRealTimers();
});

it('holds the screen on only while active', async () => {
  const { rerender } = renderHook(({ on }) => useScreenAwake(on), { initialProps: { on: false } });
  await settle();
  expect(held()).toBe(0);
  rerender({ on: true });
  await settle();
  expect(held()).toBe(1);
  rerender({ on: false });
  await settle();
  expect(held()).toBe(0);
});

it('asks again when the page comes back, and holds one at a time', async () => {
  renderHook(() => useScreenAwake(true));
  await settle();
  locks[0]!.released = true; // the browser lets go when the page is hidden
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('pointerdown'));
  await settle();
  expect(locks).toHaveLength(2);
  expect(held()).toBe(1);
});

it('lets a forgotten phone sleep, until the next touch', async () => {
  renderHook(() => useScreenAwake(true));
  await settle();
  await act(async () => { await vi.advanceTimersByTimeAsync(IDLE_MS) });
  expect(held()).toBe(0);
  window.dispatchEvent(new Event('pointerdown'));
  await settle();
  expect(held()).toBe(1);
});

it('lets go of a lock that arrives after leaving, and is harmless without support', async () => {
  const { unmount } = renderHook(() => useScreenAwake(true));
  unmount();
  await settle();
  expect(held()).toBe(0);
  Reflect.deleteProperty(navigator, 'wakeLock');
  expect(() => renderHook(() => useScreenAwake(true))).not.toThrow();
});
