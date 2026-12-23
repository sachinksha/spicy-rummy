import { describe, expect, it } from 'vitest';
import { at, fillIn, findLast, findLastIndex, randomUUID } from './oldBrowsers.ts';

describe('functions filled in on old browsers', () => {
  const list = [5, 6, 7, 8];
  const odd = (n: number) => n % 2 === 1;

  it('behave like the built-in ones', () => {
    for (const i of [0, 1, 3, 4, -1, -4, -5, 1.7, NaN]) expect(at.call(list, i)).toBe(list.at(i));
    expect(at.call([], -1)).toBeUndefined();
    expect(findLast.call(list, odd as never)).toBe(7);
    expect(findLastIndex.call(list, odd as never)).toBe(2);
    expect(findLast.call(list, (() => false) as never)).toBeUndefined();
    expect(findLastIndex.call(list, (() => false) as never)).toBe(-1);
    expect(randomUUID()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(randomUUID()).not.toBe(randomUUID());
  });

  it('are added only when missing, and stay out of loops', () => {
    const own = () => 'built in';
    const target = { has: own }
    fillIn(target, 'has', () => 'ours');
    fillIn(target, 'lacks', () => 'ours');
    expect(target.has()).toBe('built in');
    expect((target as unknown as { lacks: () => string }).lacks()).toBe('ours');
    expect(Object.keys(target)).toEqual(['has']);
  });
});
