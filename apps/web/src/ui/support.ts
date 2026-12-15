// Voluntary support for the developer. The UPI ID, name, QR code and Ko-fi page come from the shared
// project list in game-telemetry (src/projects.json), so changing them needs no release of the game.
// Payments happen in the player's UPI app or on Ko-fi: this site never handles money or card details.
// Support is a donation to the developer, never part of the game: it unlocks nothing and isn't shown during a deal.

import type { ProjectList, SupportSettings } from './MoreProjects.tsx';

/** Play Store builds set VITE_HIDE_SUPPORT=1: Google Play doesn't allow links to other ways to pay. */
export const SUPPORT_HIDDEN = import.meta.env.VITE_HIDE_SUPPORT === '1';

export interface SupportConfig extends SupportSettings {
  /** Shown in the dialog's text, e.g. "Spicy Rummy". */
  game: string;
}

export const supportFor = (list: ProjectList, game: string): SupportConfig => ({ game, ...list.support });

export const supportAvailable = (c: SupportConfig, hidden: boolean = SUPPORT_HIDDEN): boolean => !hidden && Boolean(c.upiId || c.kofi);

/** Opens the payer's UPI app with the ID, name and a note filled in; they choose the amount. */
export const upiLink = (c: SupportConfig): string =>
  `upi://pay?${new URLSearchParams({ pa: c.upiId, pn: c.upiName, cu: 'INR', tn: 'Support for the developer' }).toString()}`;

export const kofiLink = (c: SupportConfig): string => `https://ko-fi.com/${encodeURIComponent(c.kofi)}`;
