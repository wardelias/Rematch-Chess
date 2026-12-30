# Rematch

Find out why you lose at chess. Enter a chess.com username, and Rematch finds the move that decided each loss, tells you what those moves have in common, and turns them into training.

**[Open Rematch](https://rematch-chess-rho.vercel.app)**, or go straight to [the sample player](https://rematch-chess-rho.vercel.app/#/sample).

![The report for the sample player: "You lose because you play too fast", with ranked causes below](docs/report.png)

Rematch isn't affiliated with or endorsed by Chess.com.

## What it does

- **One plain verdict**, with the number of games behind it. A cause with fewer than 10 games is marked "early sign" and never becomes the headline.
- **Two labels for every loss.** What decided it: hung piece, missed tactic, bad opening, weak endgame or slowly outplayed. How it happened: rushed, time trouble, thrown win or none of these.
- **Every cause opens the exact games and moves behind it**, and trains those positions on a board. Any move that keeps your chances counts as right, not only the engine's favourite, and positions come back on a spaced schedule.
- **You against your opponents** in the same games, so you can see which mistakes are yours and which are normal at your level.
- **A share card** with the verdict and top three causes.

It starts with your last 50 rated rapid games, then works back through older ones. There's no account and no server: the engine runs in your browser, and results stay on your device.

## How it works

1. **Import.** The browser reads your games from chess.com's [public data API](https://www.chess.com/news/view/published-data-api), one month at a time, newest first.
2. **Analysis.** Several copies of Stockfish 19 (the 1.8 MB "lite" WebAssembly build) score every position at depth 12. Scores become win chances with [Lichess's formula](https://lichess.org/page/accuracy). Losing 20 points or more of win chance on one move is a blunder.
3. **The deciding move.** For each loss, this is the biggest drop after which you never got back to an even game (45%).
4. **What decided it.** The rules run in order:
   - **Hung piece:** the best reply simply wins a piece, after counting every recapture.
   - **Bad opening** or **weak endgame:** otherwise, if it came in the first 10 moves, or with six or fewer pieces left besides pawns and kings.
   - **Missed tactic:** otherwise, if a short combination won material or forced mate, for either side.
   - **Slowly outplayed:** everything else.
5. **How it happened.** Again, the first match wins:
   - **Time trouble:** you lost on time, or had under a tenth of your clock left.
   - **Rushed:** a blunder played in 5 seconds or less with over half your clock left.
   - **Thrown win:** you had been +2 or better.

The analysis code in `src/core` doesn't touch the browser, so the website, the command-line scripts and the tests all run the same code.

## Accuracy check

I compared Rematch with a separate Stockfish 17.1 analysis of my own rated rapid games from Sep 30 to Dec 27, 2026.

| | Rematch, all games | Rematch, first 208 | Separate run |
|---|---|---|---|
| Games | 220 | 208 | 208 |
| Median time per move, me | 1.8s | 1.8s | 1.8s |
| Median time per move, opponents | 3.7s | 3.7s | 3.7s |
| Blunders per game | 1.55 | 1.56 | about 1.5 |
| Blunders played in 5s or less | 62% | 63% | 64% |
| Losses after holding +2 or better | 38 | 35 | 35 |

**Why 220 games and not 208?** The other run most likely stopped early on Dec 27. Game 208 ended at 01:54 UTC that day, followed by a 10-hour break and 12 more games. Counting only the first 208 gives the middle column.

**Is depth 12 deep enough?** I ran 43 of the games again at depth 17. All 12 losses among them kept the same deciding move and both labels. The deeper run did find more blunders (77 against 67 for me), so treat blunder counts as slightly low.

**What the verdict doesn't prove.** "You play too fast" means that 42 of 87 losses were decided by a rushed blunder. It doesn't prove that speed caused them. My quick moves were blunders less often than my slow ones (3.5% against 8.3%), because easy moves get played quickly, and I scored about the same in my faster and slower games. The report says this too.

Reproduce it:

```bash
npm install
node scripts/analyze.ts wardelias123 2026-09-30 2026-12-27 results.json
node scripts/check.ts results.json
```

## Limits

- Only standard, rated games are analysed. Chess960 and other variants are skipped.
- The labels are rules, not judgement. A quiet positional error in the middlegame ends up under "slowly outplayed".
- Accuracy percentages won't match chess.com's, which uses its own formula.

## Run it yourself

You need Node 22.18 or newer.

```bash
npm install
npm run dev
```

`npm test` runs the tests and `npm run build` makes the static site in `dist`. On Vercel, import the repository and keep the default settings.

To rebuild the sample player, run `scripts/analyze.ts` as above, then `node scripts/make-sample.ts results.json <name>`. Opponents' usernames are removed from the sample.

## License

[GPL-3.0](LICENSE). Rematch includes [Stockfish.js](https://github.com/nmrugg/stockfish.js), also GPL-3.0, and uses chess.js, react-chessboard, ts-fsrs, Dexie, wouter and the Sofia Sans typeface.
