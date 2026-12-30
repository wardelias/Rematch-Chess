/**
 * Turns a results file from scripts/analyze.ts into the bundled sample player.
 * Opponents' usernames are removed: the demo doesn't need them.
 *
 *   node scripts/make-sample.ts <results.json> <display name>
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { GameDetail, GameSummary } from '../src/core/types.ts'

const [file, name] = process.argv.slice(2)
const { games, details } = JSON.parse(readFileSync(file, 'utf8')) as { games: GameSummary[]; details: GameDetail[] }
mkdirSync('public/sample', { recursive: true })
writeFileSync('public/sample/games.json', JSON.stringify({
  name,
  games: games.map((g) => ({ ...g, opponent: { ...g.opponent, name: '' } })),
}))
writeFileSync('public/sample/details.json', JSON.stringify(details))
console.log(`Wrote ${games.length} games to public/sample`)
