# Playing Spicy Rummy online: who can do what, and what happens when someone drops

For players, and for anyone building the next game. How it works inside is in [architecture.md](architecture.md#online-play).

## The short version

- One player creates a **room** and shares its link or 4-letter code. They are the **host**.
- The game runs on a **server**, not on anyone's phone, so **it survives anyone leaving, the host too**.
- Lost connection? The game reconnects by itself and **your seat is kept**, even if you press Leave.
- There is **no turn timer**, and nobody is removed automatically. A person decides when a bot steps in.

## Who can do what

| | Host | Other players |
|---|---|---|
| Share the link or code | Yes | Yes |
| Choose seats, deals and house rules, before the start | Yes | No |
| Seat bots, start the game | Yes | No |
| Play their own cards, and take back a discard until the next player acts | Yes | Yes |
| Press **Next deal** | Yes | Yes |
| Let a bot play for someone who is away | Yes | Only while the host is away |
| Give a seat back from a bot by hand | Yes | No |
| Remove a player for good | Yes | No |
| Leave and come back | Yes | Yes |
| Pause | No | No |

## Joining

| Situation | What happens |
|---|---|
| Opening the link, or entering the code | Type a name and take the next free seat. The link doesn't expire while the room exists |
| Every seat is taken | You can't join, unless the host adds a seat before the start |
| The game has already started | No new players |
| Your name is taken by someone who is here | Pick another name |
| You drop out **before** the start | Your seat is kept. From another device, the same name takes it back |

## When someone drops or leaves (the host too)

| Situation | What they see | What the others see |
|---|---|---|
| Connection lost, phone asleep, app in the background | "Reconnecting… your seat is kept", for as long as it takes | Shown as offline, usually at once, or after a minute or so if their phone just went silent. The game carries on until it is their turn, then waits for them |
| Page reloaded, or the link opened again | Straight back at the table with their cards | Nothing, or a short wait |
| Page or app closed | **Rejoin** on the first screen, while the room exists | As for a lost connection |
| Same game opened in a second tab | The new tab plays; the old one offers **Play here instead** | Nothing |
| Pressed **Leave room** | The first screen, with **Rejoin** | "Asha left the game", at once |
| Coming back on **another device**, or with cleared data, after the start | **Can't get back in** (see below) | The seat stays away; a bot can play it |

**A bot can step in.** **Let a bot play** is offered for anyone who is away. When they return they get the seat back, with the cards where the bot left them.

**The host can remove a player,** in the lobby or from **Menu > Players** during the game. This is not the same as letting a bot play for them:

| | Let a bot play | Remove |
|---|---|---|
| For | Someone who lost their connection or left | Someone who shouldn't be in the game, or won't play |
| Their seat | Theirs again when they return | A bot has it until the game ends |
| They see | Their cards, where the bot left them | "The host removed you from this game." |

Removed in the lobby, the seat becomes a bot. The host can open it again for someone else, but there are no accounts, so anyone with the link can take it, under any name. After the start nobody can. The host can't be removed.

**The host is away?** The game goes on, and any player may let a bot play, for the host too. Only the host can start a game, so before the start you wait for them.

## Good to know

- **How long a room lasts:** 24 hours after everyone has gone if the game hasn't started or is finished, 7 days if it was left halfway.
- **Another game:** create a new room.
- **Screen:** it stays on during an online game, until 10 minutes pass without a touch.
- **Your own saved game** against bots is separate, and is kept.
- **App and website play together.**
- **Fair play:** the server deals and checks every move, and sends each player only what they may see. Nobody can see your cards, the host included.

## Not possible yet

- **Getting back into a started game from another device.** Your seat is tied to the device you joined on. It holds a hidden hand, so letting someone else's device in will need the host's approval.
- Changing the host, or watching a game without playing.
