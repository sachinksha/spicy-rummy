import { useState } from 'react';
import { track } from '../telemetry/index.ts';
import { Modal } from './Modal.tsx';
import { kofiLink, upiLink, type SupportConfig } from './support.ts';

/** Phones and tablets: a UPI link can open the payment app there. */
const onPhone = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

/** Optional support for the developer: UPI from India, Ko-fi from anywhere. Unlocks nothing. */
export function SupportDialog({ config, onClose }: { config: SupportConfig; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(config.upiId).then(
      () => setCopied(true),
      () => {},
    );
    track('link_click', { target: 'upi-copy', place: 'support' });
  };

  return (
    <Modal title="Support the developer" onClose={onClose}>
      <div className="modal-body support">
        <p>
          {config.game} is free and always will be: no ads, no sign-up, nothing to buy. If you enjoy it, you can chip in towards keeping it running and
          making more games. This is a gift to the developer, not a payment for anything in the game: it’s entirely optional and doesn’t unlock anything.
        </p>
        {config.upiId && (
          <section className="support-option" aria-label="Pay with UPI">
            <h3>From India: UPI</h3>
            {config.upiQr && <img className="support-qr" src={config.upiQr} alt={`UPI QR code for ${config.upiId}`} width={180} height={180} />}
            <p className="support-id">
              <code>{config.upiId}</code>
              <button type="button" onClick={copy}>
                {copied ? 'Copied' : 'Copy'}
              </button>
            </p>
            {onPhone() && (
              <a className="support-button" href={upiLink(config)} onClick={() => track('link_click', { target: 'upi-app', place: 'support' })}>
                Open a UPI app
              </a>
            )}
          </section>
        )}
        {config.kofi && (
          <section className="support-option" aria-label="Ko-fi">
            <h3>From anywhere: Ko-fi</h3>
            <a
              className="support-button"
              href={kofiLink(config)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => track('link_click', { target: 'kofi', place: 'support' })}
            >
              Support on Ko-fi
            </a>
          </section>
        )}
        <p className="support-note">
          Payments go straight to Sachin through {[config.upiId && 'your UPI app', config.kofi && 'Ko-fi'].filter(Boolean).join(' or ')}. This site never
          sees your card or bank details. The game itself never involves real money.
        </p>
      </div>
    </Modal>
  );
}
