/**
 * Analyses a player's rated games from the command line, with the same code the website runs.
 *
 *   node scripts/analyze.ts <username> <from YYYY-MM-DD> <to YYYY-MM-DD> <out.json> [time class] [depth]
 *
 * Results are saved as they come in, so an interrupted run picks up where it left off.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { GameDetail, GameSummary, RawGame } from '../src/core/types.ts'
import type { Evaluation } from '../src/core/uci.ts'
import { analyzeGame, FAST_LIMIT } from '../src/core/analyze.ts'
import { isUsable } from '../src/core/games.ts'
import { startEngine } from './engine-node.ts'

const [username, from, to, out, timeClass = 'rapid', depth] = process.argv.slice(2)
if (!out) {
  console.error('Usage: node scripts/analyze.ts <username> <from> <to> <out.json> [time class] [depth]')
  process.exit(1)
}

const api = `https://api.chess.com/pub/player/${encodeURIComponent(username.toLowerCase())}`
const getJson = async (url: string) => {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} from ${url}`)
  return res.json()
}

const { archives } = (await getJson(`${api}/games/archives`)) as { archives: string[] }
const games: RawGame[] = []
for (const url of archives) {
  const month = url.split('/').slice(-2).join('-')
  if (month < from.slice(0, 7) || month > to.slice(0, 7)) continue
  games.push(...((await getJson(url)) as { games: RawGame[] }).games)
}
const day = (g: RawGame) => new Date(g.end_time * 1000).toISOString().slice(0, 10)
const wanted = games.filter((g) => isUsable(g) && g.time_class === timeClass && day(g) >= from && day(g) <= to)

type Store = { games: GameSummary[]; details: GameDetail[] }
const store: Store = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : { games: [], details: [] }
const done = new Set(store.games.map((g) => g.id))
const queue = wanted.filter((g) => !done.has(g.uuid)).reverse()
console.log(`${wanted.length} games in range, ${queue.length} to analyse`)

const save = () => writeFileSync(out, JSON.stringify(store))
const cache = new Map<string, Evaluation>()
const limit = depth ? { depth: Number(depth) } : FAST_LIMIT
const started = Date.now()
let finished = 0
await Promise.all(
  Array.from({ length: 4 }, async () => {
    const engine = await startEngine()
    for (let raw = queue.shift(); raw; raw = queue.shift()) {
      await engine.newGame()
      const { summary, detail } = await analyzeGame(raw, username, engine, { cache, limit })
      store.games.push(summary)
      store.details.push(detail)
      if (++finished % 10 === 0) {
        save()
        console.log(`${finished} done, ${((Date.now() - started) / 1000 / finished).toFixed(2)}s per game`)
      }
    }
    engine.close()
  }),
)
store.games.sort((a, b) => b.endTime - a.endTime)
save()
console.log(`Finished ${finished} games in ${((Date.now() - started) / 1000).toFixed(0)}s`)
