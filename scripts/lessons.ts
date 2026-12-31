/**
 * Makes the sample player's move tree and first lessons, from the same raw games as scripts/habits.ts and what it wrote.
 *
 *   node scripts/lessons.ts <raw games.json> <username> <last day YYYY-MM-DD> <coach.json> <out.json>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { isUsable } from '../src/core/games.ts'
import type { CoachData } from '../src/core/habits.ts'
import { DAY, HISTORY_DAYS, toPast } from '../src/core/history.ts'
import { buildLesson, stepsOf, type Lesson } from '../src/core/lesson.ts'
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
const lessons: Record<string, Lesson> = Object.fromEntries(rows.map((r) => [masteryKey(r), { branches: [], fine: 0 }]))
const todo = [...rows]
await Promise.all([1, 2, 3, 4].map(async () => {
  const engine = await startEngine()
  for (let row; (row = todo.shift());) {
    await engine.newGame()
    lessons[masteryKey(row)] = await buildLesson(row, gamesIn(row, games), engine, { habits })
  }
  engine.close()
}))
for (const [key, l] of Object.entries(lessons)) console.log(`${key}: ${stepsOf(l).map((s) => `${s.kind} ${Math.floor(s.ply / 2) + 1}.${s.san}${s.instead ? ` (not ${s.instead.san}, ${s.instead.cost} points)` : ''}`).join(', ') || 'nothing to teach'}`)
writeFileSync(out, JSON.stringify({ moves: games.map((g) => g.line.join(' ')), lessons }))
console.log(`${rows.length} openings, ${Object.values(lessons).filter((l) => !l.branches.length).length} without a lesson.`)
