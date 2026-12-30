/**
 * Prints the headline numbers for a file written by scripts/analyze.ts, next to an independent reference run.
 *
 *   node scripts/check.ts <results.json>
 */
import { readFileSync } from 'node:fs'
import type { GameSummary } from '../src/core/types.ts'
import { buildReport } from '../src/core/report.ts'
import { median } from '../src/core/score.ts'
import { BLUNDER } from '../src/core/analyze.ts'

const { games } = JSON.parse(readFileSync(process.argv[2], 'utf8')) as { games: GameSummary[] }
const r = buildReport(games)
const blunders = games.flatMap((g) => g.errors.filter((e) => e.before - e.after >= BLUNDER - 0.05))
const quick = blunders.filter((e) => e.spent !== null && e.spent <= 5)
const you = games.flatMap((g) => g.you_.times)
const opp = games.flatMap((g) => g.opp_.times)
const pct = (a: number, b: number) => `${((100 * a) / b).toFixed(1)}%`

console.table({
  games: { rematch: games.length, reference: 208 },
  'median seconds per move, you': { rematch: median(you), reference: 1.8 },
  'median seconds per move, opponents': { rematch: median(opp), reference: 3.7 },
  'blunders per game': { rematch: (blunders.length / games.length).toFixed(2), reference: 1.5 },
  'blunders played in 5s or less': { rematch: pct(quick.length, blunders.length), reference: '64%' },
  'losses after holding +2 or better': { rematch: r.heldWinLosses, reference: 35 },
})
console.log('record', r.record, '| verdict:', r.verdict.title, '-', r.verdict.detail)
for (const c of [...r.what, null, ...r.how]) console.log(c ? `  ${c.title}: ${c.examples.length}` : '  ---')
console.log('  still playable at the end:', r.notLost.length)
console.table(r.compare.map((c) => ({ ...c, you: c.you.toFixed(2), opp: c.opp.toFixed(2) })))
const s = r.speed!
console.log(`after the opening: ${s.fastMoves} moves in 5s or less, ${s.fastRate.toFixed(1)}% blunders; ${s.slowMoves} slower, ${s.slowRate.toFixed(1)}%`)
console.log('share of all your moves in 5s or less:', pct(you.filter((t) => t <= 5).length, you.length))
