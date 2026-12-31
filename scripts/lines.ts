/**
 * Makes the sample player's move tree and lines to learn, from the same raw games as scripts/habits.ts and what it wrote.
 *
 *   node scripts/lines.ts <raw games.json> <username> <last day YYYY-MM-DD> <coach.json> <out.json>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { isUsable } from '../src/core/games.ts'
import type { CoachData } from '../src/core/habits.ts'
import { DAY, HISTORY_DAYS, toPast } from '../src/core/history.ts'
import { buildLine, type LineMove } from '../src/core/lines.ts'
import { learnable, masteryKey } from '../src/core/mastery.ts'
import { gamesIn, openingStats } from '../src/core/repertoire.ts'
import type { RawGame } from '../src/core/types.ts'
import { startEngine } from './engine-node.ts'

const [file, username, until, coach, out] = process.argv.slice(2)
const end = Date.parse(`${until}T23:59:59Z`) / 1000
const games = (JSON.parse(readFileSync(file, 'utf8')) as RawGame[])
  .filter((g) => isUsable(g) && ['rapid', 'blitz'].includes(g.time_class) && g.end_time <= end && g.end_time > end - HISTORY_DAYS * DAY)
  .map((g) => toPast(g, username))
const { history, habits } = JSON.parse(readFileSync(coach, 'utf8')) as CoachData
// The moves are matched to the history by their place in it.
if (games.length !== history.length || games.some((g, i) => g.id !== history[i].id)) throw new Error('These games differ from the ones in the coach file.')

const rows = openingStats(history).filter((r) => r.verdict !== 'early').flatMap((r) => [r, ...learnable(history, r)])
const lines: Record<string, LineMove[]> = Object.fromEntries(rows.map((r) => [masteryKey(r), []]))
const todo = [...rows]
await Promise.all([1, 2, 3].map(async () => {
  const engine = await startEngine()
  for (let row; (row = todo.shift());) {
    await engine.newGame()
    lines[masteryKey(row)] = await buildLine(gamesIn(row, games), row.side, engine, { habits })
  }
  engine.close()
}))
for (const [key, line] of Object.entries(lines)) console.log(`${key}: ${line.map((m) => `${m.from === 'engine' ? '*' : ''}${m.san}${m.instead ? ` (not ${m.instead.san}, ${m.instead.cost} points)` : ''}`).join(' ')}`)
writeFileSync(out, JSON.stringify({ moves: games.map((g) => g.line.join(' ')), lines }))
console.log(`${rows.length} lines. * is the engine's choice.`)
