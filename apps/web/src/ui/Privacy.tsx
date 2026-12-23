import { useState } from 'react';
import { WEB_ORIGIN } from '../platform.ts';
import { SUPPORT_EMAIL, telemetry } from '../telemetry/index.ts';
import { Modal } from './Modal.tsx';

/** What the game collects, and the switch to stop it. */
export function PrivacyDialog({ onClose }: { onClose: () => void }) {
  const client = telemetry();
  const [optedOut, setOptedOut] = useState(client.optedOut);
  const reason = client.offReason;

  return (
    <Modal title="Privacy" onClose={onClose}>
      <div className="modal-body">
        <p>
          To learn how the game is played and to find bugs, Spicy Rummy sends anonymous usage data: the game settings you pick, how deals and games end
          and how long they take, when a game is left unfinished, errors, your browser or phone and its screen size, and your country and region.
        </p>
        <p>
          It never sends your name or what you type, uses no cookies or accounts, and doesn’t keep your IP address (the country and region are read from it
          and the address dropped). A random number stored on this device tells visits apart. The data is kept on Cloudflare and used only to improve these games.
        </p>
        {reason === 'no-endpoint' ? (
          <p>
            <small>This copy of the game doesn’t collect anything.</small>
          </p>
        ) : reason === 'browser-signal' ? (
          <p>
            <small>Your browser asks sites not to track you, so nothing is collected.</small>
          </p>
        ) : (
          <label className="toggle">
            <input
              type="checkbox"
              checked={!optedOut}
              onChange={(e) => {
                client.setOptOut(!e.target.checked);
                setOptedOut(!e.target.checked);
              }}
            />
            Share anonymous usage data
          </label>
        )}
        <p>
          <small>Bug reports you send yourself are always sent, with what the report form lists.</small>
        </p>
        <p>
          <small>
            Usage data and reports are deleted after 24 months. To have yours deleted sooner, email {SUPPORT_EMAIL} with this ID: <code>{client.installId}</code>
          </small>
        </p>
        <p>
          <a href={`${WEB_ORIGIN}/privacy/`} target="_blank" rel="noopener noreferrer">
            Full privacy policy
          </a>
        </p>
      </div>
    </Modal>
  );
}
