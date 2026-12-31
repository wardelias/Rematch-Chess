/**
 * Works out the sample player's coaching data from a file of raw chess.com games: repeated mistakes, and the history behind the scores.
 *
 *   node scripts/habits.ts <raw games.json> <username> <last day YYYY-MM-DD> <out.json>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import type { RawGame } from '../src/core/types.ts'
import { isUsable } from '../src/core/games.ts'
import { DAY, findLeaks, HISTORY_DAYS, toPast } from '../src/core/history.ts'
import { confirmHabits, findRepeats, habitStatus, isCurrent, lastPlayed, type CoachData } from '../src/core/habits.ts'
import { openingLines, openingStats } from '../src/core/repertoire.ts'
import { startEngine } from './engine-node.ts'

const [file, username, until, out] = process.argv.slice(2)
const end = Date.parse(`${until}T23:59:59Z`) / 1000
const time = async <T,>(name: string, work: () => T | Promise<T>) => {
  const t = performance.now()
  const r = await work()
  console.log(`${name}: ${((performance.now() - t) / 1000).toFixed(1)}s`)
  return r
}
const raw = (JSON.parse(readFileSync(file, 'utf8')) as RawGame[])
  .filter((g) => isUsable(g) && ['rapid', 'blitz'].includes(g.time_class) && g.end_time <= end && g.end_time > end - HISTORY_DAYS * DAY)
const history = await time(`read ${raw.length} games`, () => raw.map((g) => toPast(g, username)))
const repeats = await time('find repeats', () => findRepeats(history))
console.log(`${repeats.length} moves played three times or more`)

const engines = await Promise.all([1, 2, 3, 4].map(() => startEngine()))
const { habits, checks } = await time('check with the engine', () => confirmHabits(repeats, engines))
engines.forEach((e) => e.close())
console.log(`${Object.values(checks).filter((c) => c.deep).length} rechecked at depth 18 or more, ${habits.length} confirmed`)
for (const h of habits) console.log(`${isCurrent(h) ? '       ' : habitStatus(h, lastPlayed(h)).padEnd(7)} ${h.mistake.san} ${h.times} of ${h.visits}, better ${h.mistake.bestSan}, ${h.mistake.before} to ${h.mistake.after} | ${h.opening} | ${h.mistake.note}`)
console.table(openingStats(history).filter((o) => o.verdict !== 'early'))
console.table(findLeaks(history, 'rapid'))
const data: CoachData = {
  // The sample's opponents stay anonymous.
  history: history.map(({ line: _, url: __, ...g }) => g),
  scanned: { games: history.length, classes: ['rapid', 'blitz'] },
  lines: openingLines(history),
  habits,
  checking: null,
}
writeFileSync(out, JSON.stringify(data))
