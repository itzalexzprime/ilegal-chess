# Ilegal Chess: design

## Intent
A chess website where powerup cards break normal chess. Fun, with both chaos and strategy.
Static site on GitHub Pages; no accounts, just a nickname.

**Not goals:** accounts, ranking, spectators, chat, clocks, a game server.
**Failure looks like:** generic AI-looking design, leaked hidden cards, a card that wins at once.

## Approaches (multiplayer)
1. **Action log with sealed secrets (chosen by the owner).** Each browser replays an append-only log
   and rejects illegal actions. Hidden things are published as hashes and revealed later.
2. Action log on trust: less work, card and trap cheating undetectable.
3. State snapshots: simplest, but changes are hard to validate.

## Rules decided by the owner
- **Protected king:** a normal move may not leave your own king attacked.
- **Shield drops:** if your king is attacked and neither a move nor a card can save it, you may make
  any move. The king must still be captured or destroyed. No safe move while *not* attacked is a draw.

## Rules from the brief
- Normal chess movement. Win by capturing or destroying the king; both kings at once is a draw.
- After every 5 of their own moves a player sees 3 cards and keeps 1. Hand limit 3: swap or skip.
- At most one card per turn, played before moving. A player with no possible move or card draws.
- Double Move's second move cannot capture a king.

## Build order
Engine, board and local play, cards, bots, multiplayer, polish and deploy. Test and check in a real
browser after each.

## Rules decided by the builder
- A turn is: optional card, then a move. Double Move counts as one turn.
- **No king capture on a turn you played a card.** The opponent always gets a turn to answer.
- **Meteor is delayed:** it marks a 2x2 area and strikes after the opponent's next turn.
- Cards never put a pawn on the first or last rank.
- Square traps (Banana Peel, Tripwire, Landmine) can only be placed on ranks 3 to 6.
- The opponent can see how many face-down cards you have, but not which or where.
- Any arrival on a square (move, castle, teleport, shove) triggers an enemy trap there.
- Frozen pieces do not attack. Shielded pieces cannot be captured (traps and meteors still destroy).
- Kings cannot be frozen, shoved, mind-controlled or revived.
- If a card is the only way to save the king, it must be played.
- Draft happens at the end of your 5th, 10th, 15th... turn.
- Draw also by agreement, and after 75 turns each with no capture, pawn move or card.

## Cards (18)
| Rarity | Card | Effect |
|---|---|---|
| Common | Shield | Your piece cannot be captured during the opponent's next turn |
| Common | Sidestep | Move your piece one square to an empty square |
| Common | Freeze | An enemy piece cannot move on its next turn |
| Common | Shove | Push an enemy piece one square back toward its own side |
| Common | Banana Peel (trap) | The piece landing here slides one more square |
| Common | Tripwire (trap) | The piece landing here is frozen next turn |
| Rare | Teleport | Move your piece, not the king, to any empty square |
| Rare | Double Move | Move twice |
| Rare | Landmine (trap) | Destroys the piece that lands here |
| Rare | Swap | Swap two of your pieces |
| Rare | Barricade | Block an empty square for three turns |
| Rare | Horse Costume | One of your pieces may also move like a knight this turn |
| Rare | Stampede | Every pawn steps one square forward if it can |
| Rare | Booby Trap (trap) | Whatever captures this piece of yours is destroyed |
| Legendary | Meteor | Destroys a 2x2 area, your pieces too, after one opponent turn |
| Legendary | Revive | Return a captured piece to your back two ranks |
| Legendary | Mind Control | Move an enemy piece once |
| Legendary | Field Promotion | Turn your pawn into a knight or bishop |

Draw weights: common 60, rare 30, legendary 10.

## Architecture
- `src/engine`: pure TypeScript, no DOM, no `Math.random`. `apply(state, action)` returns a new state
  plus events (for animation and sound). Randomness and hidden information come in as inputs.
  Cards are data plus an effect.
- `src/bots`: search over a *redacted view* (public state plus own hand), run in a Web Worker.
- `src/net`: Firebase Realtime Database and anonymous auth; action log, sealed secrets, presence.
- `src/ui`: React.

## Hidden information online
- Each player commits `hash(secret)`, then publishes a nonce. Draft offers come from
  `secret + opponent nonce`, so neither side controls them.
- Each pick and each trap is published as a salted hash and revealed on use or at game end.
- While a player has armed traps, they answer every opposing action with "triggered" or "nothing".
- At game end both reveal secrets and the log is audited.
- Remaining limits: chess-computer help, and abandoning a game before reveal.

## Design
Green and cream board, quiet surroundings; the boldness goes into the cards (flat colour,
one custom icon each, rarity colour). No gradients, glass, glow or emoji. First screen is the menu
with the board front and centre. Piece set must be openly licensed and credited.
Sounds are synthesised in code, so they need no licence.
