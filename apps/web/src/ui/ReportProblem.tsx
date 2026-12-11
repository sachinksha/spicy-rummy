import { useState } from 'react';
import { APP_VERSION, BUILD, currentReportContext, telemetry } from '../telemetry/index.ts';
import type { ReportCategory } from '../telemetry/telemetry.ts';
import { Modal } from './Modal.tsx';

const ISSUES_URL = 'https://github.com/sachinksha/spicy-rummy/issues/new';

const CATEGORIES: { value: ReportCategory; label: string }[] = [
  { value: 'blocked', label: 'Something stopped me playing' },
  { value: 'wrong', label: 'Something looked wrong' },
  { value: 'idea', label: 'An idea' },
];

const GAME_PARTS = new Set(['game', 'log', 'record']);
const withoutGame = (context: Record<string, unknown>) => Object.fromEntries(Object.entries(context).filter(([key]) => !GAME_PARTS.has(key)));

type Sent = { state: 'idle' } | { state: 'sending' } | { state: 'sent'; id: number } | { state: 'failed' };

/** Sends a bug report or an idea, with the current game attached so it can be replayed. */
export function ReportDialog({ onClose }: { onClose: () => void }) {
  const [context] = useState(() => currentReportContext());
  const hasGame = 'game' in context;
  const [category, setCategory] = useState<ReportCategory>('wrong');
  const [message, setMessage] = useState('');
  const [contact, setContact] = useState('');
  const [attachGame, setAttachGame] = useState(true);
  const [sent, setSent] = useState<Sent>({ state: 'idle' });

  const issueUrl = `${ISSUES_URL}?${new URLSearchParams({ title: message.split('\n')[0]!.slice(0, 80), body: `${message}\n\nVersion ${APP_VERSION} (${BUILD})` }).toString()}`;

  if (sent.state === 'sent') {
    return (
      <Modal title="Report a problem" onClose={onClose}>
        <div className="modal-body">
          <p role="status">Thank you. It was sent as report #{sent.id}.</p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Report a problem" onClose={onClose}>
      <form
        className="modal-body report"
        onSubmit={(e) => {
          e.preventDefault();
          setSent({ state: 'sending' });
          void telemetry()
            .report({ category, message, contact, context: attachGame ? context : withoutGame(context) })
            .then((result) => setSent(result.ok ? { state: 'sent', id: result.id } : { state: 'failed' }));
        }}
      >
        <fieldset>
          <legend>What is it?</legend>
          {CATEGORIES.map(({ value, label }) => (
            <label key={value} className="choice">
              <input type="radio" name="category" checked={category === value} onChange={() => setCategory(value)} />
              {label}
            </label>
          ))}
        </fieldset>
        <label>
          What happened?
          <textarea required rows={4} maxLength={4000} value={message} onChange={(e) => setMessage(e.target.value)} />
        </label>
        <label>
          Email or GitHub name, if you’d like a reply (optional)
          <input type="text" maxLength={200} value={contact} onChange={(e) => setContact(e.target.value)} />
        </label>
        {hasGame && (
          <label className="toggle">
            <input type="checkbox" checked={attachGame} onChange={(e) => setAttachGame(e.target.checked)} />
            Attach this game (cards and moves), so it can be replayed
          </label>
        )}
        <small>Also sent: the game’s version, your browser and screen size, your last 30 actions here, and recent errors.</small>
        {sent.state === 'failed' && (
          <p className="error" role="alert">
            It couldn’t be sent.{' '}
            <a href={issueUrl} target="_blank" rel="noopener noreferrer">
              Open a GitHub issue instead
            </a>
            .
          </p>
        )}
        <button type="submit" className="primary" disabled={sent.state === 'sending' || message.trim() === ''}>
          {sent.state === 'sending' ? 'Sending…' : 'Send'}
        </button>
      </form>
    </Modal>
  );
}
