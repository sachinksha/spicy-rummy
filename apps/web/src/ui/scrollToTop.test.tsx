import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useScrollToTopOnChange } from './scrollToTop.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Probe({ k }: { k: unknown }) {
  useScrollToTopOnChange(k);
  return null;
}

/** Page scrolled to 800; reduced motion, so the scroll is one instant call we can count. */
function setup() {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') }));
  Object.defineProperty(window, 'scrollY', { value: 800, configurable: true });
  return vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
}

describe('scroll to top on a new view', () => {
  it('does not scroll on the first render, only when the key changes', () => {
    const scrollTo = setup();
    const { rerender } = render(<Probe k="deal:0" />);
    expect(scrollTo).not.toHaveBeenCalled();
    rerender(<Probe k="deal:0" />);
    expect(scrollTo).not.toHaveBeenCalled();
    rerender(<Probe k="deal:1" />);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('treats null as a pause: the result showing does not scroll, the next deal does', () => {
    const scrollTo = setup();
    const { rerender } = render(<Probe k="0:0" />);
    rerender(<Probe k={null} />);
    expect(scrollTo).not.toHaveBeenCalled();
    rerender(<Probe k="0:1" />); // a redeal: same deal number, one more record
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('leaves a page that is already at the top alone', () => {
    const scrollTo = setup();
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
    const { rerender } = render(<Probe k="setup" />);
    rerender(<Probe k="game" />);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
