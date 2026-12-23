// The dialogs App owns (privacy, report a problem, more games). The footer opens them; so does the
// game's Menu, which stands in for the footer while a game is on screen.

import { createContext } from 'react';

export type SiteDialog = 'privacy' | 'report' | 'projects';

export const OpenSiteDialog = createContext<(dialog: SiteDialog) => void>(() => {});
