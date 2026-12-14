// Seat names for the UI. Offline: "You" and a bot name from packages/bots/src/botNames.ts. Online: the players' own names.
// GameScreen provides the client's nameOf; components read it with useSeatName().

import { seatName, type SeatNamer } from '@spicy-rummy/protocol';
import { createContext, useContext } from 'react';

export const SeatNamesContext = createContext<SeatNamer>((seat) => seatName(seat));
export const useSeatName = (): SeatNamer => useContext(SeatNamesContext);

// The name lists and the pickers are shared with the server: see packages/bots/src/botNames.ts.
export { pickBotNames } from '@spicy-rummy/bots';
