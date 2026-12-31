# <picture><source media="(prefers-color-scheme: dark)" srcset="docs/logo/rematch-logo-dark-bg.svg"><img src="docs/logo/rematch-logo-light-bg.svg" alt="Rematch" width="360"></picture>

Find the chess mistakes you keep repeating, and fix them on a board. Enter a chess.com username. Rematch reads your last year of games, finds the bad moves you play again and again, and turns them into training.

**[Open Rematch](https://rematchchess.com)**, or go straight to [the sample player](https://rematchchess.com/#/sample).

| | | |
|---|---|---|
| ![The Coach screen for the sample player: "You've passed up a free pawn 20 times", with the repeated moves below](docs/coach.png) | ![Training: a wrong move with the reply on the board](docs/train.png) | ![The Caro-Kann page: 50% won over 520 games, with advice](docs/opening.png) |

Rematch isn't affiliated with or endorsed by Chess.com.

## What it does

- **Moves you keep repeating.** The same position and the same costly move, three or more times in 12 months, with how often you've played it ("20 of 20 times"). The strongest one is the headline.
- **Training from your own mistakes.** Find the better move on the board. A wrong move gets its reply, so you see why it fails. Any move close to the best counts. A solved position is done for good, and a missed one comes back the next day.
- **It remembers.** Today's 5 is one set a day that you can leave and pick up again. Solved positions, habits and week tasks get a tick and stay visible, and one page lists everything you've solved. This is saved in your browser, on this device.
- **Play it out.** After a solved position, play five moves against the engine without losing more than 10 points of win chance.
- **Did it work?** Each visit fetches your new games and looks for those positions. A habit you've trained is "Not seen yet", "Still there", "Improving" or "Broken" (a good move in the last three real games that got there), with a before and after count and links to the games.
- **Openings.** Every opening you meet, by color, with wins, draws, losses and a verdict: keep it, about even or fix it. Each one has its variations, your repeated mistakes on a board, a drill, and where its losses are decided. That last part tells a bad opening from a good one you lose later.
- **Your move tree.** Step through an opening on the board. Every move shows how often it was played there and how often you won, and your repeated mistakes are marked. Games are grouped by move order.
- **Opening lessons.** Only what you don't play well yet, from positions in your own games. Each move is a **Fix** (a costly move you keep playing), **Settle** (you've found the right move before, but not every time) or **New** (you've never played it there), with what you played and what it cost. You learn the moves with arrows, then from memory.
- **Opening mastery.** Three stars per opening: learn a lesson, fix its mistakes, and win three real games without slipping on a move you learned. Levels grow with each of those steps. None of it is taken back.
- **Bosses.** Your losses grouped by what decided them. Every position you solve takes a bite out of the boss, and beating one unlocks the next.
- **XP, levels, stars and combos** for training, and a streak with one free rest day a week.
- **A week plan** with one thing to do each day, and coaching text with a bit of humor.
- **Where the points go**: thrown wins, long games and games after a loss, next to your opponents' numbers from the same games.
- **Sample sizes everywhere.** Anything with fewer than 10 games behind it is marked "early sign" and never becomes the headline.

It starts with your last 50 rated rapid games, then works back through older ones. There's no account: the engine runs in your browser, and results stay on your device. The only thing that leaves it is described under [AI coach](#ai-coach).

## How it works

### Repeated mistakes

1. **Replay.** Rematch replays the first 15 moves of every rapid and blitz game from the last 12 months, and groups them by position and move. Reaching the same position by another move order counts too.
2. **Check.** Moves you played three times or more go to the engine. Quick looks at depth 12 and 15 sort out the harmless ones. The rest are checked at depth 18, then again at depth 20.
3. **Keep.** A move stays if it costs 5 points of win chance or more in both deep checks.

This is separate from the game analysis below, because small opening mistakes cost too little to show up as blunders. It's also why the first finding is there within seconds.

### Lost games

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

### Opening lessons

1. **Your positions.** Rematch goes through the positions you reach most in an opening, up to 24 of them, each from three games or more. Your first two moves choose the opening, so they're never questioned.
2. **What you already do well is left out.** That's any position where your moves cost less than 2 points of win chance on average, where you play one sound move at least half the time, or where your last three games went right.
3. **The rest is what you learn.** The engine checks your moves at depth 15, and the costly ones again at depth 18. Only a move that costs 5 points or more gets into a lesson. The positions where you lose the most in total come first.
4. **Replies that give you trouble.** If you win clearly less often after one of the other side's replies, over ten games or more, the lesson has a path against it.
5. **Few mistakes?** Then the lesson follows your most common paths until they reach a costly move, or one move past where your games end.

The next lesson never repeats what you've learned. An opening with nothing to teach says so.

### AI coach

Claude (Haiku 5.5) writes the words, and nothing else. It never judges a position, because language models invent moves.

1. **Facts in.** For up to five repeated mistakes, the server gets the position, the move played, the best move, the reply, the win chances and the counts. No username and no games. It plays the moves through itself and refuses anything that isn't legal chess.
2. **Words out.** Claude returns a title, a question, a hint, an explanation and a tip for each, plus the week plan.
3. **Check.** Code rejects text that names a move, square, piece or number that isn't in the facts, that judges the position, gets wrong whose piece it is or where it stands, gives the answer away or sounds insulting. Claude gets one more try. After that, the app uses its own text.

Without the AI everything still works with the app's own text. The sample player never calls it: its text is stored in `public/sample/words.json` and passes the same checks.

**Costs are limited.** The API key stays on the server. Reports are cached, each visitor gets five new ones a day, and the server stops for the month when it reaches its spending cap. Those counters live in Vercel's Runtime Cache, which can be cleared at any time, so set a spend limit in the Claude Console as well. That one is the hard stop.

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

**Repeated moves.** For the sample player, 427 moves came up three times or more in 1,653 games, and 34 of them hold up at 5 points or more. To test the quick looks, I ran 382 of the 427 at depth 18 without them. That run had 33 moves at 5 points or more. Rematch keeps 29. The other four cost between 5.1 and 6.4 there and fall under 5 in one of the two deep checks, so they sit right on the line.

**Rushed moves don't prove speed is the problem.** 42 of 87 losses were decided by a rushed blunder. It doesn't prove that speed caused them. My quick moves were blunders less often than my slow ones (3.5% against 8.3%), because easy moves get played quickly, and I scored about the same in my faster and slower games. The report says this too.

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

The AI coach is off until you add these environment variables on Vercel:

| Variable | |
|---|---|
| `ANTHROPIC_API_KEY` | A key from the Claude Console. Mark it as sensitive. |
| `AI_MONTHLY_USD` | Most to spend per calendar month. 5 if you leave it out, 0 turns the AI off. |

To rebuild the sample player, run `scripts/analyze.ts` as above, then `node scripts/make-sample.ts results.json <name>`. `scripts/habits.ts` makes the repeated moves and opening scores. `scripts/lessons.ts` makes the move tree and the first lessons. The coaching text in `words.json` is written by hand, and the tests check it against the new numbers. Opponents' usernames are removed from the sample.

## License

[GPL-3.0](LICENSE). Rematch includes [Stockfish.js](https://github.com/nmrugg/stockfish.js), also GPL-3.0, and uses chess.js, Dexie, wouter and the Fredoka and Nunito typefaces.
