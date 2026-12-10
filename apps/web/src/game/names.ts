// Seat names for the UI. Offline: "You" and "Bot 2". Online: the players' own names.
// GameScreen provides the client's nameOf; components read it with useSeatName().

import { seatName, type SeatNamer } from '@spicy-rummy/protocol';
import { createContext, useContext } from 'react';

export const SeatNamesContext = createContext<SeatNamer>((seat) => seatName(seat));
export const useSeatName = (): SeatNamer => useContext(SeatNamesContext);
