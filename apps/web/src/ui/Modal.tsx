import { useEffect, useRef, type ReactNode } from 'react';

/** A dialog over the page, like the rules: Escape or a click outside closes it. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);

  const id = `modal-${title.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby={id} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="result modal">
        <div className="rules-head">
          <h2 id={id}>{title}</h2>
          <button type="button" ref={close} onClick={onClose}>
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
