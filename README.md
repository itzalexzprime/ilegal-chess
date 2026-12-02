# Ilegal Chess

Chess, until somebody plays a card. **[Play it](https://itzalexzprime.github.io/ilegal-chess/)**

Play a bot (Easy, Medium, Hard), two players on one screen, a friend by invite link, or a random
opponent. No accounts, just a nickname. Online play needs a Firebase project:
see [FIREBASE_SETUP.md](FIREBASE_SETUP.md).

## Rules
- Pieces move as in normal chess, including castling, en passant and promotion.
- Win by capturing or destroying the king. There is no checkmate.
- An ordinary move can't leave your king attacked. If nothing can save it, you may move anywhere,
  and it can be taken.
- After every 5 of your moves you see 3 cards and keep 1. You can hold 3.
- At most one card a turn, before moving. You can't take a king on a turn you played a card.
- Meteor marks its area and strikes after the opponent's next turn.
- Cards never put a pawn on the first or last rank.
- Banana Peel, Tripwire and Landmine can only be placed on ranks 3 to 6.
- No possible move or card, both kings gone at once, agreement, or 75 turns each with nothing
  happening is a draw.

## Cards
| Card | Rarity | Effect |
|---|---|---|
| Shield | Common | Your piece can't be captured during the opponent's next turn |
| Sidestep | Common | Move your piece one square to an empty square |
| Freeze | Common | An enemy piece can't move or capture next turn |
| Shove | Common | Push an enemy piece one square back |
| Banana Peel | Common, trap | The piece landing here slips one more square |
| Tripwire | Common, trap | The piece landing here is stuck for its next turn |
| Teleport | Rare | Move your piece, not the king, to any empty square |
| Double Move | Rare | Two moves; neither can capture a king |
| Landmine | Rare, trap | Destroys the piece that lands here |
| Swap | Rare | Two of your pieces trade places |
| Barricade | Rare | Block a square for three turns |
| Horse Costume | Rare | A piece may also move like a knight this turn |
| Stampede | Rare | Every pawn charges one square forward |
| Booby Trap | Rare, trap | Whatever captures this piece is destroyed too |
| Meteor | Legendary | Destroys a 2×2 area, your pieces included |
| Revive | Legendary | Return a captured piece to your back two ranks |
| Mind Control | Legendary | Move an enemy piece once, not the king |
| Field Promotion | Legendary | Turn your pawn into a knight or bishop |

## Development
```powershell
npm install
```
```powershell
npm run dev
```
```powershell
npm test
```
`npm run test:rules` runs two real clients against the Firebase emulators (needs Java 21+).

| Folder | What's in it |
|---|---|
| `src/engine` | Rules engine: pure TypeScript, no UI, no randomness |
| `src/bots` | Search and card choice, run in a Web Worker |
| `src/net` | Online play: protocol, sealed secrets, Firebase |
| `src/game`, `src/ui` | Game sessions and React components |

**Adding a card:** add its id to `CardId` in `src/engine/types.ts`, an entry in `CARDS`
(`src/engine/cards.ts`), an icon in `src/ui/CardIcon.tsx`, and a bot value in `src/bots/bot.ts`.
The compiler points at anything you miss.

Pushing to `main` tests, builds and publishes to GitHub Pages.

## Credits
- Chess pieces by [Cburnett](https://commons.wikimedia.org/wiki/Category:SVG_chess_pieces),
  [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). The only change is an added
  `viewBox` attribute where one was missing. The files in `public/pieces` stay under that license.
- Fonts: Bricolage Grotesque and Atkinson Hyperlegible, SIL Open Font License.
- Logo, card icons and sounds were made for this project.
