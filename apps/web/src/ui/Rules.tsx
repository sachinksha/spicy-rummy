// The rulebook inside the game. content/rules.md is the player-facing part of the
// rulebook doc (the spec): re-export it when the rulebook changes.
//
// Every rule gets an anchor (#R17) and every "(R8)" in the text links to its rule, so
// messages that quote a rule can open the rules right at it.

import { marked } from 'marked';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import rulesMarkdown from '../content/rules.md?raw';

const RULE_ID = /^([RP]\d{1,2})\.$/;
const RULE_REF = /\b([RP]\d{1,2})\b/g;

/** The rules as HTML with anchors and cross-links. Exported for tests. */
export function rulesHtml(markdown: string = rulesMarkdown): string {
  const doc = new DOMParser().parseFromString(marked.parse(markdown, { async: false }), 'text/html');
  const ids = new Set<string>();
  // A rule paragraph starts with its bold label: "**R17. Drop (…).**"
  for (const p of doc.querySelectorAll('p')) {
    const label = p.querySelector('strong:first-child')?.textContent?.trim().split(' ')[0] ?? '';
    const id = RULE_ID.exec(label)?.[1];
    if (id && p.firstElementChild === p.querySelector('strong:first-child')) {
      p.id = id;
      p.classList.add('rule');
      ids.add(id);
    }
  }
  // Link references in plain text (not inside a rule's own label, links or headings).
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  for (const text of texts) {
    const parent = text.parentElement;
    if (!parent || parent.closest('a, h1, h2, h3') || (parent.tagName === 'STRONG' && parent.parentElement?.classList.contains('rule') && parent === parent.parentElement.firstElementChild)) continue;
    const value = text.data;
    if (!value.match(RULE_REF)) continue;
    const frag = doc.createDocumentFragment();
    let last = 0;
    for (const m of value.matchAll(RULE_REF)) {
      if (!ids.has(m[1]!)) continue;
      frag.append(value.slice(last, m.index));
      const a = doc.createElement('a');
      a.href = `#${m[1]}`;
      a.textContent = m[1]!;
      frag.append(a);
      last = m.index + m[0].length;
    }
    frag.append(value.slice(last));
    text.replaceWith(frag);
  }
  return doc.body.innerHTML;
}

export function RulesDialog({ rule = null, onClose }: { rule?: string | null; onClose: () => void }) {
  const html = useMemo(() => rulesHtml(), []);
  const body = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);

  // Reads refs only, so it never changes.
  const jumpTo = useCallback((id: string) => {
    const target = body.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
    if (!target) return;
    target.scrollIntoView?.({ block: 'start' });
    body.current?.querySelectorAll('.rule-flash').forEach((el) => el.classList.remove('rule-flash'));
    target.classList.add('rule-flash');
  }, []);

  useEffect(() => {
    close.current?.focus();
    if (rule) jumpTo(rule);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [rule, onClose, jumpTo]);

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="rules-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="result rules">
        <div className="rules-head">
          <h2 id="rules-title">Rules</h2>
          <button type="button" ref={close} onClick={onClose}>
            Close
          </button>
        </div>
        <div
          ref={body}
          className="rules-body"
          // Our own bundled rulebook, not user input.
          dangerouslySetInnerHTML={{ __html: html }}
          onClick={(e) => {
            const link = (e.target as HTMLElement).closest('a[href^="#"]');
            if (!link) return;
            e.preventDefault(); // stay on this page; don't touch the address or history
            jumpTo(link.getAttribute('href')!.slice(1));
          }}
        />
      </div>
    </div>
  );
}

/** A "Rules" button that opens the rules dialog. */
export function RulesButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        Rules
      </button>
      {open && <RulesDialog onClose={close} />}
    </>
  );
}
