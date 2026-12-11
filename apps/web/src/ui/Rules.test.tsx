import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RulesDialog, rulesHtml } from './Rules.tsx';

afterEach(cleanup);

describe('rules', () => {
  it('gives every rule an anchor and links references to them', () => {
    const doc = new DOMParser().parseFromString(rulesHtml(), 'text/html');
    const ids = [...doc.querySelectorAll('p.rule')].map((p) => p.id);
    expect(ids).toEqual([...Array.from({ length: 30 }, (_, i) => `R${i + 1}`), 'P1', 'P2', 'P3', 'P4', 'P5']);
    // R2 mentions R7 and R28: both become links; the rule's own label does not.
    const r2 = doc.getElementById('R2')!;
    expect([...r2.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(expect.arrayContaining(['#R7', '#R28']));
    expect(r2.querySelector('strong a')).toBeNull();
    // Players see titles, not IDs.
    expect(r2.querySelector('strong')!.textContent).toBe('Goal of the game.');
    expect(r2.querySelector('a[href="#R7"]')!.textContent).toBe('wild joker');
    expect(doc.body.textContent).not.toMatch(/\b[RP]\d{1,2}\b/);
  });

  it('opens at a rule, follows a link inside the page, and closes on Escape', () => {
    const onClose = vi.fn<() => void>();
    render(<RulesDialog rule="R19" onClose={onClose} />);
    const r19 = document.getElementById("R19")!;
    expect(r19.classList.contains('rule-flash')).toBe(true);
    fireEvent.click(r19.querySelector("a[href=\"#P4\"]")!);
    expect(document.getElementById("P4")!.classList.contains('rule-flash')).toBe(true);
    expect(location.hash).toBe('');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Rules' })).toBeTruthy();
  });
});
