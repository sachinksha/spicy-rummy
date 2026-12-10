# Spicy Rummy — Rulebook

*First written December 2026. This file is the source of truth; edit it here, alongside the code.*

This is the spec for **Spicy Rummy**: 13-card Indian Rummy, played in the Deals format against bots, with optional rules as house-rule settings. Every rule has an ID (R1…R30 for the game, P1…P5 for player aids), so the code and its tests can point at exactly the rule they implement.

The base rules come from [Pagat](https://www.pagat.com/rummy/indian.html), [Octro's tutorial](https://rummy.octro.com/tutorial), [PlayingCards.io](https://playingcards.io/@playingcardsio/indian-rummy) and [Wikipedia](https://en.wikipedia.org/wiki/Indian_Rummy), with house changes applied. **Game setup and house rules** near the end lists every setting and its default.

## Objective

**R1. Goal of a hand.** Be the first player to arrange all 13 cards into valid sequences and sets, then declare. Melds stay hidden in your hand until you declare; nothing goes on the table during play.

**R2. Goal of the game.** A game is a fixed number of deals (hands), 1, 3, 5 or 7, chosen at setup. In a game of 3 or more deals, the first and last deals have no wild joker (R7) and score double (R28), unless the joker-free ends house rule is turned off. In each deal the winner scores 0 and every loser takes penalty points (R25–R29). After the last deal, the lowest total wins. A tie goes to the player who won more deals.

## Setup

**R3. Players.** 2 to 6: you against bots, or with friends online, with bots filling any empty seats.

**R4. Decks.** Standard 52-card decks shuffled together, each with its 2 printed jokers:

| Players | Decks | Printed jokers | Total cards |
| --- | --- | --- | --- |
| 2 | 1 | 2 | 54 |
| 3–6 | 3 | 6 | 162 |

No game uses 2 decks. Until December 2026, 2–3 players used 2 decks and 4–6 used 3; games saved then keep the decks they were dealt with, so they replay exactly.

**R5. Card rank.** A, 2, 3 … 10, J, Q, K. The ace can be low or high: A-2-3 and Q-K-A are both sequences, but K-A-2 is not.

**R6. Dealer and direction.** Players cut, and the lowest card deals first. The dealer deals 13 cards to each player, one at a time. Play passes clockwise, and the deal moves one seat clockwise each hand.

**R7. Wild joker.** After the deal, take a random card from the stock and place it **face down**, crosswise under the stock. Every card of that rank, in all four suits, is a wild joker for this deal. If the card is a printed joker, shuffle it back into the stock and take another; the wild joker is never a printed joker. In a game of 3 or more deals, the **first and last deals have no wild joker**: only the printed jokers are wild. This is the joker-free ends house rule, on by default; turned off, every deal has a wild joker.

**R8. Seeing the wild joker.** The wild joker stays hidden until a player chooses to look. On their turn, a player whose hand holds a pure sequence or a London (R13), as checked by the game, may look at it. The others are only told that this player has seen it, and a marker appears beside that player's name. Once every player has seen it, it's turned face up. Until a player has seen it, wild-joker cards are plain cards for that player (R14). A player may choose never to look; R28 says what that's worth. In a one-deal game the wild joker is turned face up for everyone as soon as it is drawn, so there is nothing to unlock, unless the face-up house rule is turned off.

**R9. Stock and open pile.** The remaining cards go face down as the **stock**. Turn the top card face up beside it to start the **open pile** (the discard pile).

## Melds

**R10. Pure sequence.** 3 or more consecutive cards of the same suit with **no joker** standing in, for example 5♥ 6♥ 7♥.

**R11. Impure sequence.** 3 or more consecutive cards of the same suit, with one or more jokers standing in for missing cards, for example 5♥ 🃏 7♥.

**R12. Set.** 3 or 4 cards of the same rank, each in a different suit. Jokers can fill gaps. Even with three decks, a suit can't repeat inside a set.

**R13. London (3 decks only).** 3 identical cards, same rank and same suit, for example 7♥ 7♥ 7♥. It's only possible with 3 decks (3–6 players). No joker can stand in for a missing card. A London counts as a pure sequence everywhere: for a valid declaration (R22), for counting a loser's hand (R26) and for seeing the wild joker (R8).

**R14. Jokers.** Printed jokers and wild jokers (R7) can stand in for any card in an impure sequence or a set. A printed joker never counts toward a pure sequence. A wild-joker card in its **natural place** keeps a sequence pure: if 5s are wild, 4♥ 5♥ 6♥ is still a pure sequence. Unused jokers in your hand cost nothing when points are counted. Until a player has seen the wild joker (R8), wild-joker cards are plain cards for them: they can't stand in for anything and score at face value. A meld needs at least one card that isn't standing in as a joker: three printed jokers on their own aren't a meld.

**R15. One meld per card.** A card can't belong to two melds at once. When a group fits more than one kind of meld, it counts as the kind that helps a declaration most: pure sequence, then London, then impure sequence, then set. For example, 7♥ 🃏 🃏 counts as an impure sequence, not a set.

| Cards | Meld | Valid? |
| --- | --- | --- |
| 4♠ 5♠ 6♠ 7♠ | Pure sequence | Yes |
| Q♦ K♦ A♦ | Pure sequence | Yes, ace high |
| 4♥ 5♥ 6♥, with 5s wild | Pure sequence | Yes, the 5♥ is in its natural place (R14) |
| K♣ A♣ 2♣ | — | No, sequences don't wrap |
| 9♥ 🃏 J♥ | Impure sequence | Yes, the joker stands for 10♥ |
| 8♠ 8♥ 8♦ 8♣ | Set | Yes |
| 7♥ 7♥ 7♥ | London | Yes with 3 decks; counts as a pure sequence (R13) |
| 3♣ 3♣ 3♦ | — | No, a suit repeats |
| 6♦ 6♠ 6♥ 6♣ 🃏 | — | No, a set has at most 4 cards |

## Turn structure

Every turn is draw, then discard, until someone can declare. Play starts with the player next to the dealer, in the direction from R6.

```text
start of turn ──► (first turn only: ask for a redeal, R16)  (drops on: drop, R17)
      │
      ▼
   draw (R18): top of the stock, or top of the open pile
      │
      ├──► discard one card (R19) ──► next player's turn   (undo until they act, P4)
      │
      └──► declare (R21): 14th card on the finish slot, show melds ──► others show hands (R24) ──► score (R25–R29)
```

**R16. Redeal for three doubles (3 decks only).** A **double** is two identical cards, same rank and suit; a London or a pair of printed jokers doesn't count. A player whose starting hand holds three or more doubles may ask for a redeal at the start of their first turn, before their first draw. The game offers this only when the hand qualifies. A 2-player game uses one deck, so it has no doubles and no redeals. The requester's hand is shown to everyone, then the deal is void as in R20: everyone scores 0 and the same dealer deals again. The redeal doesn't count toward the number of deals, so a redealt first deal is still the first deal (R7, R28).

**R17. Drop (house rule, off by default).** With drops off, nobody can leave a deal, at the start or later; every hand is played to the end. The only way out is to abandon the whole game by starting or setting up a new one. With drops on, a player may drop at the start of their turn, before drawing: a **first drop**, before their first draw, costs 20 points; a **middle drop**, any time after that, costs 40.

A dropped player's cards are out of play and are never shown, and play skips their seat for the rest of the deal. They have nothing to show after a declaration. If everyone but one player drops, that player wins the deal at once and scores 0. A dropped player pays their drop penalty whatever happens next, including a wrong declaration by someone else (R23), unless the deal is void (R16, R20), in which case nobody pays.

**R18. Draw.** Take the top card of the stock or the top card of the open pile, including a joker. You now hold 14 cards. A draw can't be undone.

**R19. Discard.** Place one card face up on the open pile, bringing your hand back to 13. You can't discard the card you just took from the open pile. A discard can be undone until the next player acts (P4).

**R20. Stock runs out.** Shuffle the open pile, except its top card, into a new stock. This happens at most once per deal. If the stock runs out a second time, the deal is void: everyone scores 0 and the deal is replayed, without counting toward the number of deals (R2).

## Declaring

**R21. How to declare.** After drawing, if 13 of your 14 cards form valid melds, place the 14th card face down on the **finish slot** instead of discarding, then show your melds. Any of the 14 cards can go on the finish slot, including one just taken from the open pile. By default the game doesn't check the hand: you judge it yourself, and a wrong declaration costs 80 points (R23). With **classic declarations** turned off, the game checks first and **Declare** is only available when the declaration is valid (P2).

**R22. Valid declaration.** All 13 cards are in melds, with **at least two sequences**, and **at least one of them pure**. The second sequence can be pure or impure, and a London counts as a pure sequence (R13), so a London and an impure sequence are enough. Sets are optional.

Valid, with a pure and an impure sequence:

| Meld | Cards |
| --- | --- |
| Pure sequence | 3♥ 4♥ 5♥ 6♥ |
| Impure sequence | 9♣ 🃏 J♣ |
| Set | 7♠ 7♦ 7♣ |
| Set | Q♠ Q♥ Q♦ |

Not valid, because it has no second sequence:

| Meld | Cards |
| --- | --- |
| Pure sequence | 3♥ 4♥ 5♥ 6♥ |
| Set | 9♣ 🃏 9♠ |
| Set | 7♠ 7♦ 7♣ |
| Set | Q♠ Q♥ Q♦ |

**R23. Wrong declaration (classic declarations, on by default).** With the **classic declarations** house rule on, the game doesn't check declarations. A wrong one ends the deal at once: the declarer takes 80 points and everyone else scores 0, since the declarer's cards have been seen. With it off, an invalid declaration can't happen (R21).

**R24. After a valid declaration.** Every other player arranges their own cards into melds to cut their penalty points (R26), then shows their hand.

## Scoring

**R25. Card values.** Only cards that aren't in a valid meld count.

| Card | Points |
| --- | --- |
| A, K, Q, J | 10 each |
| 2–10 | Face value |
| Printed joker, or wild joker once seen (R8) | 0 |

**R26. Counting a loser's hand.**

What counts depends on the loser's melds:

| Loser's hand | What counts |
| --- | --- |
| Pure sequence and a second sequence | Only the unmelded cards |
| Pure sequence, no second sequence | Every card except the pure sequence |
| No pure sequence | All 13 cards |

**R27. 80-point cap.** A loser takes at most 80 points in one deal. The **no cap** house rule (off by default) removes the cap.

**R28. Point multipliers.** After the cap, a loser's card points are multiplied in these cases:

- **First and last deals** of a game of 3 or more deals: ×2.
- **Winner never saw the wild joker** (R8): ×2. This can't apply in deals with no wild joker, or in a one-deal game, whether the wild joker is face up or hidden.
- **Never got a turn:** ×½, rounded up, for a loser whose first turn never came because someone declared first.

Multipliers combine, so ×2 and ×½ cancel out. Example: in the first deal, a loser with 55 points who never got a turn takes 55 × 2 × ½ = 55. With the cap on, the most a loser can take in one deal is 160. Fixed penalties, for a drop (R17) or a wrong declaration (R23), are never multiplied.

**R29. Settling up.** The winner of a deal scores 0. Each loser's points for the deal are added to their game total (R2): their card points after the cap and multipliers (R27, R28), or a drop penalty (R17), or a wrong-declaration penalty (R23).

**R30. Discards by player.** There is still one open pile with one card on top (R18), but everyone can see every card each player has discarded this deal, in the order they threw it: who picked it up from the open pile, which cards went back into the stock when it was rebuilt (R20), and which were thrown after that player had seen the wild joker (R8). An undone discard (P4) leaves no trace. This is our house variant, in which each player keeps their own discard stack.

## Player aids

These help players avoid mistakes. They change the interface only, never the rules. For a player who hasn't seen the wild joker (R8), every aid treats wild-joker cards as plain cards, so no aid gives it away.

**P1. Meld grouping (always on).** Players drag cards into groups. The game labels each group live as a pure sequence, impure sequence, set, London or invalid, and shows any cards left ungrouped.

**P2. Declaration check (when classic declarations is off).** A ready-to-declare indicator lights up when the groups make a valid declaration (R22), and Declare is disabled until then. With classic declarations on, the default, players judge their own hands and a wrong declaration is penalised instead (R23).

**P3. Hints (house rule, on by default).** The game highlights the top open-pile card when it fits one of your groups or near-groups. The game can't know your plan, so it only asks before a discard that is almost certainly a mistake: throwing a joker, or breaking a meld while you hold a card that is in no meld (it names that card). For any other discard it never asks; it may show a note while the card is selected, when that card could still join a meld in clearly more ways than your weakest loose card. The note gives the numbers: how many unseen cards would put each card into a meld, counting run extensions, rearrangements and jokers. After someone declares, it shows how many points your groups leave and the lowest possible, offers the best grouping, and asks before you show a hand that could cost fewer points (R24, R26).

**P4. Undo discard.** A discard can be undone until the next player acts; looking at the wild joker (R8) counts as acting. Bots wait about 3 seconds before moving to leave room for it. Draws can't be undone, because a stock card has already been seen (R18).

**P5. Game log.** Every action is recorded with a timestamp, along with the duration of each deal and game. There's no time limit on turns or games.

## Game setup and house rules

These settings are chosen when a game is set up. The defaults give the standard Spicy Rummy game.

| Setting | Rule | Default | Options |
| --- | --- | --- | --- |
| Players | R3 | — | 2–6: you plus bots, or friends online plus bots |
| Number of deals | R2 | — | 1, 3, 5 or 7 |
| Joker-free first and last deals | R7, R28 | On | Off: a wild joker in every deal, and no end-deal doubling (3 or more deals only) |
| Wild joker face up | R8 | On | Off: each player unlocks the wild joker as usual; still no doubling (1-deal games only) |
| Drops | R17 | Off | On: first drop 20, middle drop 40 |
| No 80-point cap | R27 | Off | On: losers pay full hand value |
| Classic declarations | R23 | On | Off: the game checks declarations, so a wrong one can't happen (P2) |
| Hints | P3 | On | Off: no highlights or discard confirmations |

## Build requirements

- **Opponents:** bots first, with the architecture ready to add online play with friends.
- **Undo and replay:** built in from the start (P4, P5). The same foundation should make multiplayer straightforward.
- **Platform:** a web game in TypeScript and React.
- **Learning goal:** use the project to learn system design and prepare for principal frontend engineer interviews.
- **Time:** no time limits; log the time of every game (P5).

## From rulebook to game

1. **Spec:** this rulebook. Every rule and player aid has an ID to test against.
2. **Architecture doc:** rules engine, game-state model, bots, house-rule config, UI, and the path to online play.
3. **Build in milestones:**
   1. Rules engine and a test for every rule ID
   2. Table UI with meld grouping (P1) and the declaration check (P2)
   3. Bots
   4. Deals scoring, hints, undo and the game log
   5. Online play with friends
4. **Playtest:** tweak rules here, and keep the doc and the game in step.
